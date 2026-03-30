import { GoogleGenAI, Type } from "@google/genai";
import { NewsArticle, UserProfile, FilterScope } from "../types";

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;

if (!API_KEY) {
  throw new Error("Missing VITE_GEMINI_API_KEY in .env");
}

const ai = new GoogleGenAI({ apiKey: API_KEY });
export const summarizeContent = async (text: string): Promise<string> => {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.0-flash",
            contents: `Summarize this news content in 2 concise sentences for a mindfulness app: "${text.substring(0, 1000)}"`,
            config: { maxOutputTokens: 100 }
        });
        return response.text || "No summary available.";
    } catch (e) {
        console.error("GEMINI: Summarization failed", e);
        return "Summary unavailable.";
    }
};

/**
 * Categorizes the news into sentiment and checks for sensationalism.
 */
export const analyzeSentiment = async (headline: string): Promise<"positive" | "neutral" | "negative"> => {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.0-flash",
            contents: `Analyze this news headline for sentiment and credibility.
            
            Classify as:
            - POSITIVE: Genuine good news, constructive updates, scientific breakthroughs, or uplifting community stories.
            - NEGATIVE: Tragic news, accidents, toxic politics, clickbait, sensationalist claims.
            - NEUTRAL: Factual, objective, and dry reporting.
            
            Headline: "${headline}"`,
            config: { 
                maxOutputTokens: 20,
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        sentiment: { type: Type.STRING },
                        isSensational: { type: Type.BOOLEAN },
                        credibilityScore: { type: Type.NUMBER }
                    },
                    required: ["sentiment"]
                }
            }
        });
        const data = JSON.parse(response.text || "{}");
        const sentiment = (data.sentiment || "neutral").toLowerCase();
        
        if (data.isSensational === true || (data.credibilityScore !== undefined && data.credibilityScore < 0.4)) {
            return "negative";
        }

        if (sentiment.includes("positive")) return "positive";
        if (sentiment.includes("negative")) return "negative";
        return "neutral";
    } catch (e) {
        console.error("GEMINI: Sentiment Analysis Failed", e);
        return "neutral";
    }
}

/**
 * Rewrites a potentially sensationalist headline into a factual one.
 */
export const rewriteHeadline = async (headline: string): Promise<string> => {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.0-flash",
            contents: `Rewrite this news headline to be factual, calm, and non-sensational: "${headline}"`,
            config: { 
                maxOutputTokens: 100,
                responseMimeType: "application/json",
                responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                        rewritten: { type: Type.STRING }
                    },
                    required: ["rewritten"]
                }
            }
        });
        const data = JSON.parse(response.text || "{}");
        return data.rewritten || headline;
    } catch (e) {
        return headline;
    }
}

/**
 * Processes a raw NewsArticle with AI enrichment.
 */
export const processArticleDetox = async (article: NewsArticle): Promise<NewsArticle> => {
    try {
        // Run AI tasks in parallel for speed
        const [sentiment, rewrittenTitle, summary] = await Promise.all([
            analyzeSentiment(article.title),
            rewriteHeadline(article.title),
            (article.summary && article.summary.length > 50) ? Promise.resolve(article.summary) : summarizeContent(article.title + " " + (article.content || ""))
        ]);
        
        return {
            ...article,
            originalTitle: article.title,
            rewrittenTitle,
            sentiment,
            summary
        };
    } catch (e) {
        console.error("GEMINI: processArticleDetox failed", e);
        return article;
    }
};

/**
 * Generates an encouraging detox tip.
 */
export const analyzeDetoxProgress = async (readHistoryCount: number, userName: string): Promise<string> => {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.0-flash",
            contents: `User ${userName} read ${readHistoryCount} articles. Give 1 short encouraging detox tip.`,
            config: { maxOutputTokens: 30 }
        });
        return response.text || "Stay mindful.";
    } catch (e) {
        return "Balance is key.";
    }
}

const buildBaseParagraph = (article: NewsArticle & { content?: string }): string => {
  const cleanContent = (article.content || "")
    .replace(/\[\+\d+\schars\]/g, "")
    .trim();

  const pieces = [
    article.title ? `${article.title}.` : "",
    article.summary ? article.summary : "",
    cleanContent ? cleanContent : "",
    article.source ? `According to ${article.source}, this development is being closely followed.` : "",
    article.category ? `It falls under ${article.category}.` : "",
    article.country ? `The story is linked to ${article.country}.` : ""
  ].filter(Boolean);

  let paragraph = pieces.join(" ").replace(/\s+/g, " ").trim();

  // Guarantee it is paragraph-like even when article data is thin
  if (paragraph.length < 120) {
    paragraph = [
      article.title ? `${article.title}.` : "This article reports on an important development.",
      article.summary || "Available details point to a notable current-affairs update.",
      article.source ? `The report is attributed to ${article.source}.` : "The report comes from a news source.",
      article.category ? `It is categorized under ${article.category}.` : "",
      article.country ? `The development is associated with ${article.country}.` : ""
    ]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  return paragraph;
};

export const summarizeSelectedArticle = async (
  article: NewsArticle & { content?: string }
): Promise<string> => {
  const baseParagraph = buildBaseParagraph(article);

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `
You are an AI editor for a news demo app.

Rewrite the article details below into one polished news paragraph.

Rules:
- Write exactly one paragraph
- Keep it between 90 and 140 words
- Be neutral and factual
- Use only the facts provided
- Do not invent facts
- Do not refuse
- Do not say information is missing
- Do not write filler like "Here is the summary"

Article details:
${baseParagraph}
      `,
      config: {
        maxOutputTokens: 250
      }
    });

    const text =
      response?.text ||
      response?.candidates?.[0]?.content?.parts?.[0]?.text ||
      "";

    const cleaned = text.trim();

    // If AI gives weak output, keep the fallback paragraph
    if (!cleaned || cleaned.length < 80) {
      return baseParagraph;
    }

    return cleaned;
  } catch (e) {
    console.error("GEMINI summarizeSelectedArticle error:", e);
    return baseParagraph;
  }
};