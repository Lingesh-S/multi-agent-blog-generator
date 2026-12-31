"""
LLM Provider Abstraction

Provides unified interface for different LLM providers.
"""

import logging
from abc import ABC, abstractmethod
from collections.abc import Iterator
from contextlib import closing

from src.config import get_llm_config


def _content_to_text(content) -> str:
    """
    Chat models may return a list of content blocks instead of a string
    (for example reasoning models); keep only the text parts.
    """
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    parts = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
        elif isinstance(block, dict) and block.get("type") == "text":
            parts.append(block.get("text", ""))
    return "".join(parts)


class BaseLLMProvider(ABC):
    """Abstract base class for LLM providers"""

    @abstractmethod
    def generate(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> str:
        """Generate text completion"""
        pass

    @abstractmethod
    def stream(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> Iterator[str]:
        """Generate text completion piece by piece"""
        pass


def _stream_text(llm, prompt: str) -> Iterator[str]:
    """Yield the text of a chat model's reply; closing it also stops the model"""
    with closing(llm.stream(prompt)) as chunks:
        for chunk in chunks:
            text = _content_to_text(chunk.content)
            if text:
                yield text


class OllamaProvider(BaseLLMProvider):
    """Ollama local LLM provider"""

    def __init__(
        self,
        model: str,
        base_url: str,
        timeout: float | None = None,
        num_ctx: int | None = None
    ):
        from langchain_ollama import ChatOllama

        self.model = model
        self.base_url = base_url
        options = {}
        if timeout is not None:
            # ChatOllama hands client_kwargs to its httpx client
            options["client_kwargs"] = {"timeout": timeout}
        if num_ctx is not None:
            # Otherwise Ollama uses its server-wide context length, which can be
            # large enough to push a small model off the GPU
            options["num_ctx"] = num_ctx
        self.llm = ChatOllama(
            model=model,
            base_url=base_url,
            **options
        )
        self.logger = logging.getLogger("llm.ollama")
        self.logger.info(f"Initialized Ollama with model: {model}")

    def generate(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> str:
        """
        Generate completion using Ollama.

        Args:
            prompt: Input prompt
            temperature: Sampling temperature
            max_tokens: Maximum tokens to generate

        Returns:
            Generated text
        """
        try:
            # Per-call copy so concurrent calls don't overwrite each other's
            # settings (Ollama calls max tokens num_predict)
            llm = self.llm.model_copy(
                update={"temperature": temperature, "num_predict": max_tokens}
            )

            response = llm.invoke(prompt)
            return _content_to_text(response.content)

        except Exception as e:
            self.logger.error(f"Ollama generation failed: {str(e)}")
            raise

    def stream(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> Iterator[str]:
        """Generate completion using Ollama, yielding text as it is written"""
        try:
            yield from _stream_text(
                self.llm.model_copy(update={"temperature": temperature, "num_predict": max_tokens}),
                prompt
            )
        except Exception as e:
            self.logger.error(f"Ollama generation failed: {str(e)}")
            raise


class OpenAIProvider(BaseLLMProvider):
    """OpenAI API provider"""

    def __init__(self, model: str, api_key: str, timeout: float | None = None):
        from langchain_openai import ChatOpenAI

        self.model = model
        options = {}
        if timeout is not None:
            options["timeout"] = timeout
        self.llm = ChatOpenAI(
            model=model,
            api_key=api_key,
            **options
        )
        self.logger = logging.getLogger("llm.openai")
        self.logger.info(f"Initialized OpenAI with model: {model}")

    def generate(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> str:
        """
        Generate completion using OpenAI.

        Args:
            prompt: Input prompt
            temperature: Sampling temperature
            max_tokens: Maximum tokens to generate

        Returns:
            Generated text
        """
        try:
            # Per-call copy so concurrent calls don't overwrite each other's settings
            llm = self.llm.model_copy(
                update={"temperature": temperature, "max_tokens": max_tokens}
            )

            response = llm.invoke(prompt)
            return _content_to_text(response.content)

        except Exception as e:
            self.logger.error(f"OpenAI generation failed: {str(e)}")
            raise

    def stream(
        self,
        prompt: str,
        temperature: float = 0.7,
        max_tokens: int = 2000
    ) -> Iterator[str]:
        """Generate completion using OpenAI, yielding text as it is written"""
        try:
            yield from _stream_text(
                self.llm.model_copy(update={"temperature": temperature, "max_tokens": max_tokens}),
                prompt
            )
        except Exception as e:
            self.logger.error(f"OpenAI generation failed: {str(e)}")
            raise


class LLMProvider:
    """
    Main LLM provider that delegates to appropriate implementation.
    """

    def __init__(self, config: dict | None = None):
        """
        Initialize LLM provider based on configuration.

        Args:
            config: Optional configuration dict, otherwise uses global settings
        """
        if config is None:
            config = get_llm_config()

        self.logger = logging.getLogger("llm.provider")

        provider_type = config["provider"]
        model = config["model"]
        timeout = config.get("timeout")

        # Initialize appropriate provider
        if provider_type == "ollama":
            base_url = config.get("base_url", "http://localhost:11434")
            self.provider = OllamaProvider(
                model=model,
                base_url=base_url,
                timeout=timeout,
                num_ctx=config.get("num_ctx")
            )

        elif provider_type == "openai":
            api_key = config.get("api_key")
            if not api_key:
                raise ValueError("OpenAI API key required but not provided")
            self.provider = OpenAIProvider(model=model, api_key=api_key, timeout=timeout)

        else:
            raise ValueError(f"Unknown LLM provider: {provider_type}")

        self.default_temperature = config.get("temperature", 0.7)
        self.default_max_tokens = config.get("max_tokens", 2000)

        self.logger.info(f"LLM Provider initialized: {provider_type} ({model})")

    def generate(
        self,
        prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None
    ) -> str:
        """
        Generate text completion.

        Args:
            prompt: Input prompt
            temperature: Sampling temperature (uses default if None)
            max_tokens: Max tokens to generate (uses default if None)

        Returns:
            Generated text string
        """
        temp = temperature if temperature is not None else self.default_temperature
        tokens = max_tokens if max_tokens is not None else self.default_max_tokens

        self.logger.debug(f"Generating with temp={temp}, max_tokens={tokens}")

        return self.provider.generate(
            prompt=prompt,
            temperature=temp,
            max_tokens=tokens
        )

    def stream(
        self,
        prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None
    ) -> Iterator[str]:
        """Same as generate, but yields the text piece by piece"""
        return self.provider.stream(
            prompt=prompt,
            temperature=temperature if temperature is not None else self.default_temperature,
            max_tokens=max_tokens if max_tokens is not None else self.default_max_tokens
        )
