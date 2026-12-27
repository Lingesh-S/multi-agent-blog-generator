import type { ArticleRequest } from "./lib/api";

export const IDEAS: ArticleRequest[] = [
  {
    topic: "How community solar works for people who rent",
    user_requirements: "Explain how signing up works, typical savings and common catches",
    target_audience: "renters", tone: "friendly", word_count: 700,
  },
  {
    topic: "What small teams should know before adopting AI agents",
    user_requirements: "Cover costs, risks and one realistic first project",
    target_audience: "startup founders", tone: "professional", word_count: 1200,
  },
  {
    topic: "Database indexes explained with everyday examples",
    user_requirements: "Show when an index helps and when it slows things down",
    target_audience: "junior developers", tone: "technical", word_count: 700,
  },
  {
    topic: "Starting a balcony vegetable garden in a hot climate",
    user_requirements: "Focus on containers, watering and crops that cope with heat",
    target_audience: "first-time gardeners", tone: "casual", word_count: 400,
  },
];
