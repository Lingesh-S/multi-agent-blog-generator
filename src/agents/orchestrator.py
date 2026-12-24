"""
Multi-Agent Orchestrator

Coordinates the workflow between all agents using LangGraph.
"""

import logging
from typing import Any

from langgraph.graph import END, StateGraph

from src.agents.editor import EditorAgent
from src.agents.researcher import ResearcherAgent
from src.agents.writer import WriterAgent
from src.config import get_settings
from src.state.schema import AgentState, AgentStatus, create_initial_state, validate_state

# State fields that belong to one reviewed draft
DRAFT_FIELDS = (
    "blog_post",
    "blog_title",
    "blog_metadata",
    "editor_feedback",
    "quality_score",
    "needs_revision",
)


def _failed_agents(state: dict[str, Any]) -> list[str]:
    """Names of the agents whose latest run failed"""
    return [
        name for name, status in state.get("agent_status", {}).items()
        if getattr(status, "value", status) == "failed"
    ]


class WorkflowExecutionError(RuntimeError):
    """Raised when one or more workflow agents fail to produce a blog post."""


class MultiAgentOrchestrator:
    """
    Main orchestrator that builds and executes the multi-agent workflow.

    This class uses LangGraph to create a state machine that coordinates
    the execution of multiple specialized agents.
    """

    def __init__(self, config: dict[str, Any] | None = None):
        """
        Initialize the orchestrator.

        Args:
            config: Optional configuration dictionary
        """
        self.config = config or {}
        self.settings = get_settings()
        self.logger = logging.getLogger("orchestrator")

        # Initialize agents
        self.researcher = ResearcherAgent(config=self.config.get("researcher"))
        self.writer = WriterAgent(config=self.config.get("writer"))
        self.editor = EditorAgent(config=self.config.get("editor")) if self.settings.editor_enabled else None

        # Build workflow graph
        self.app = self._build_graph()

        self.logger.info("Multi-Agent Orchestrator initialized")

    def _build_graph(self) -> StateGraph:
        """
        Build the LangGraph workflow.

        Returns:
            Compiled StateGraph application
        """
        workflow = StateGraph(AgentState)

        # Add agent nodes
        workflow.add_node("Researcher", self.researcher)
        workflow.add_node("Writer", self.writer)

        # Add editor if enabled
        if self.editor is not None:
            workflow.add_node("Editor", self.editor)

        # Define workflow edges
        workflow.set_entry_point("Researcher")
        workflow.add_edge("Researcher", "Writer")

        if self.editor is not None:
            # With editor: Researcher -> Writer -> Editor -> END
            workflow.add_edge("Writer", "Editor")
            workflow.add_edge("Editor", END)
        else:
            # Without editor: Researcher -> Writer -> END
            workflow.add_edge("Writer", END)

        # Compile the graph
        app = workflow.compile()

        self.logger.info(f"Workflow built with {len(workflow.nodes)} agents")
        return app

    def run(
        self,
        topic: str,
        user_requirements: str | None = None,
        target_audience: str = "general",
        tone: str = "professional",
        word_count: int = 500
    ) -> dict[str, Any]:
        """
        Execute the complete multi-agent workflow.

        Args:
            topic: Main topic for blog generation
            user_requirements: Additional requirements
            target_audience: Target audience
            tone: Writing tone
            word_count: Target word count

        Returns:
            Final state dictionary with blog_post and metadata
        """
        self.logger.info(f"Starting workflow for topic: {topic}")

        # Create initial state
        initial_state = create_initial_state(
            topic=topic,
            user_requirements=user_requirements,
            target_audience=target_audience,
            tone=tone,
            word_count=word_count
        )

        # Validate initial state
        is_valid, error = validate_state(initial_state)
        if not is_valid:
            self.logger.error(f"Invalid initial state: {error}")
            raise ValueError(f"Invalid initial state: {error}")

        # Execute workflow
        try:
            result = self._finalize(self.app.invoke(initial_state))

            failed_agents = _failed_agents(result)
            if failed_agents or not result.get("blog_post"):
                names = ", ".join(failed_agents) if failed_agents else "workflow"
                raise WorkflowExecutionError(
                    f"{names} did not produce a blog post; check provider configuration and logs"
                )

            self.logger.info("Workflow completed successfully")
            self._log_execution_summary(result)

            return result

        except Exception as e:
            self.logger.error(f"Workflow execution failed: {str(e)}", exc_info=True)
            raise

    def run_from_state(self, state: AgentState) -> dict[str, Any]:
        """
        Execute workflow from a given state.

        Useful for resuming from a checkpoint or running with custom state.

        Args:
            state: Initial state dictionary

        Returns:
            Final state dictionary
        """
        # Validate state
        is_valid, error = validate_state(state)
        if not is_valid:
            raise ValueError(f"Invalid state: {error}")

        return self._finalize(self.app.invoke(state))

    def _finalize(self, result: dict[str, Any]) -> dict[str, Any]:
        """Adjust the final state before it is checked and returned"""
        return result

    def _log_execution_summary(self, result: dict[str, Any]) -> None:
        """Log summary of execution metrics"""

        execution_times = result.get("execution_time", {})
        total_time = sum(execution_times.values())

        self.logger.info("=" * 50)
        self.logger.info("EXECUTION SUMMARY")
        self.logger.info("=" * 50)

        for agent, time in execution_times.items():
            percentage = (time / total_time * 100) if total_time > 0 else 0
            self.logger.info(f"{agent}: {time:.2f}s ({percentage:.1f}%)")

        self.logger.info(f"Total Time: {total_time:.2f}s")

        # Log blog metadata
        metadata = result.get("blog_metadata", {})
        if metadata:
            self.logger.info(f"Word Count: {metadata.get('word_count', 0)}")
            self.logger.info(f"Reading Time: {metadata.get('estimated_reading_time', 0)} min")

        # Log quality score if available
        quality_score = result.get("quality_score")
        if quality_score is not None:
            self.logger.info(f"Quality Score: {quality_score:.2f}")

        self.logger.info("=" * 50)


class IterativeOrchestrator(MultiAgentOrchestrator):
    """
    Extended orchestrator that supports iterative refinement.

    Allows the Writer to revise based on Editor feedback in a loop. The best
    scoring draft is returned, so a failed or weaker revision never replaces it.
    """

    def __init__(self, config: dict[str, Any] | None = None, max_iterations: int | None = None):
        """
        Initialize the orchestrator.

        Args:
            config: Optional configuration dictionary
            max_iterations: Most drafts to write, defaults to the MAX_DRAFTS setting
        """
        super().__init__(config)
        self.max_iterations = self.settings.max_drafts if max_iterations is None else max_iterations

    def _build_graph(self) -> StateGraph:
        """
        Build workflow graph with iteration support.

        Returns:
            Compiled StateGraph with conditional routing
        """
        workflow = StateGraph(AgentState)

        # Add nodes
        workflow.add_node("Researcher", self.researcher)
        workflow.add_node("Writer", self.writer)

        if self.editor is not None:
            workflow.add_node("Editor", self._review_draft)

        # Set entry point
        workflow.set_entry_point("Researcher")
        workflow.add_edge("Researcher", "Writer")

        if self.editor is not None:
            # A failed draft leaves nothing new to review
            workflow.add_conditional_edges(
                "Writer",
                lambda state: "end" if _failed_agents(state) else "review",
                {"review": "Editor", "end": END}
            )

            # Add conditional edge from Editor
            workflow.add_conditional_edges(
                "Editor",
                self._should_continue_iterating,
                {
                    "continue": "Writer",  # Go back to writer for revision
                    "end": END  # Finish workflow
                }
            )
        else:
            workflow.add_edge("Writer", END)

        return workflow.compile()

    def _review_draft(self, state: AgentState) -> dict[str, Any]:
        """Run the editor and remember the draft if it is the best one so far"""
        update = self.editor(state)
        score = update.get("quality_score")
        best = state.get("best_draft")

        if score is not None and (best is None or score >= best["quality_score"]):
            reviewed = {**state, **update}
            update["best_draft"] = {field: reviewed.get(field) for field in DRAFT_FIELDS}

        return update

    def _finalize(self, result: dict[str, Any]) -> dict[str, Any]:
        """Return the best reviewed draft instead of the latest one"""
        best = result.pop("best_draft", None)
        if best is None:
            return result

        # An earlier draft was reviewed, so a failure here only lost a revision
        agent_status = dict(result.get("agent_status", {}))
        for name in _failed_agents(result):
            self.logger.warning(f"{name} failed during revision; keeping the best earlier draft")
            agent_status[name] = AgentStatus.COMPLETED

        return {**result, **best, "agent_status": agent_status}

    def _should_continue_iterating(self, state: AgentState) -> str:
        """
        Determine if iteration should continue.

        Args:
            state: Current state

        Returns:
            "continue" or "end"
        """
        draft_iterations = state.get("draft_iterations", 0)
        needs_revision = state.get("needs_revision", False)
        quality_score = state.get("quality_score")

        # The editor could not review this draft
        if _failed_agents(state):
            return "end"

        # Check iteration limit
        if draft_iterations >= self.max_iterations:
            self.logger.info(f"Max iterations ({self.max_iterations}) reached")
            return "end"

        # Check if revision is needed
        if not needs_revision:
            self.logger.info("No revision needed")
            return "end"

        # Without a score there is nothing to revise against
        if quality_score is None:
            self.logger.warning("Editor returned no quality score; ending iteration")
            return "end"

        # Check quality threshold
        if quality_score >= 0.8:
            self.logger.info(f"Quality threshold met: {quality_score:.2f}")
            return "end"

        self.logger.info(f"Continuing iteration {draft_iterations + 1}")
        return "continue"
