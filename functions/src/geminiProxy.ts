import { onCall, HttpsError } from "firebase-functions/v2/https";
import { GoogleGenAI, Type } from "@google/genai";
import { checkRateLimit } from "./rateLimiter";

// API key is read from the server-side Functions environment variable.
// Set it with: firebase functions:secrets:set GEMINI_API_KEY
// Or for local emulation, add GEMINI_API_KEY=... to functions/.env (never committed).
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new HttpsError("internal", "Gemini API key not configured on server");
  }
  return new GoogleGenAI({ apiKey });
}

type CourseEntry = { course: { code: string; title: string }; grade: string; score: number };

type GeminiAction =
  | { action: "generateAssistantResponse"; prompt: string; contextData: string }
  | { action: "parseGradeSheetImage"; base64Image: string; mimeType: string }
  | { action: "generateAcademicInsights"; studentName: string; courses: CourseEntry[]; gpa: string }
  | { action: "draftAnnouncement"; rawInput: string; tone: string; senderRole: string; audience: string };

export const geminiProxy = onCall({ enforceAppCheck: true }, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Must be signed in to use AI features");
  }

  await checkRateLimit(request.auth.uid, "geminiProxy", { maxCalls: 20, windowSeconds: 60 });

  const data = request.data as GeminiAction;
  const ai = getAiClient();

  switch (data.action) {
    case "generateAssistantResponse": {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: data.prompt,
        config: {
          systemInstruction:
            `You are an intelligent assistant for the UniFlow Student Information System.\n` +
            `Your goal is to help staff and students with tasks.\n\n` +
            `Context Data provided:\n${data.contextData}\n\n` +
            `Answer concisely and professionally. If generating a report, use markdown formatting.`,
        },
      });
      return { text: response.text };
    }

    case "parseGradeSheetImage": {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: {
          parts: [
            { inlineData: { mimeType: data.mimeType, data: data.base64Image } },
            {
              text: "Analyze this image of a grade sheet. Extract the Student IDs and their corresponding Scores (0-100). Return the data as a JSON array.",
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                studentId: { type: Type.STRING },
                score: { type: Type.NUMBER },
              },
              required: ["studentId", "score"],
            },
          },
        },
      });
      return { text: response.text };
    }

    case "generateAcademicInsights": {
      const transcriptSummary = data.courses
        .map((c) => `${c.course.code} (${c.course.title}): Grade ${c.grade}, Score ${c.score}`)
        .join("\n");
      const prompt =
        `Student: ${data.studentName}\nCurrent GPA: ${data.gpa}\n\nTranscript:\n${transcriptSummary}\n\n` +
        `Please provide a brief, professional academic performance review.\n` +
        `1. Identify top strengths.\n` +
        `2. Identify areas for improvement (if any).\n` +
        `3. Suggest 2 specific actionable study or career tips based on these subjects.\n\n` +
        `Keep the tone encouraging but objective. Use Markdown for formatting.`;
      const response = await ai.models.generateContent({
        model: "gemini-3-pro-preview",
        contents: prompt,
      });
      return { text: response.text };
    }

    case "draftAnnouncement": {
      const prompt =
        `You are a professional college communications assistant.\n` +
        `Draft an announcement based on the following details:\n\n` +
        `Raw Input: "${data.rawInput}"\nTone: ${data.tone}\nSender Role: ${data.senderRole}\nTarget Audience: ${data.audience}\n\n` +
        `Output Requirements:\n` +
        `- Title: Catchy and relevant.\n` +
        `- Body: Clear, professional, and properly formatted using Markdown.\n` +
        `- If URGENT, make it concise and authoritative.\n` +
        `- If FRIENDLY, use a welcoming voice.\n` +
        `- Do not include placeholders like [Your Name], assume the system appends the sender's signature.\n\n` +
        `Format the response as a JSON object with keys: "title" and "body".`;
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              body: { type: Type.STRING },
            },
            required: ["title", "body"],
          },
        },
      });
      return { text: response.text };
    }

    default:
      throw new HttpsError("invalid-argument", "Unknown action");
  }
});
