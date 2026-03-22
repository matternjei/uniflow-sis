
import { getFunctions, httpsCallableFromURL } from "firebase/functions";
import { getApp } from "firebase/app";
import { functionUrls } from "../firebaseConfig";

// All Gemini calls are routed through the server-side Firebase Cloud Function
// (functions/src/geminiProxy.ts) so the API key never touches the client bundle.

type GeminiProxyResponse = { text: string };

type GeminiProxyRequest =
  | { action: "generateAssistantResponse"; prompt: string; contextData: string }
  | { action: "parseGradeSheetImage"; base64Image: string; mimeType: string }
  | { action: "generateAcademicInsights"; studentName: string; courses: unknown[]; gpa: string }
  | { action: "draftAnnouncement"; rawInput: string; tone: string; senderRole: string; audience: string };

function getProxy() {
  const functions = getFunctions(getApp());
  return httpsCallableFromURL<GeminiProxyRequest, GeminiProxyResponse>(functions, functionUrls.geminiProxy);
}

// 1. General Assistant Chat
export const generateAssistantResponse = async (prompt: string, contextData: string): Promise<string> => {
  try {
    const result = await getProxy()({ action: "generateAssistantResponse", prompt, contextData });
    return result.data.text ?? "";
  } catch (error) {
    console.error("Gemini proxy error:", error);
    return "I'm sorry, I'm having trouble processing that request right now.";
  }
};

// 2. AI Grade Sheet Scanner (Image to JSON)
export const parseGradeSheetImage = async (base64Image: string, mimeType: string): Promise<string> => {
  try {
    const result = await getProxy()({ action: "parseGradeSheetImage", base64Image, mimeType });
    return result.data.text ?? "[]";
  } catch (error) {
    console.error("Grade Scan Error:", error);
    throw new Error("Failed to extract data from image.");
  }
};

// 3. AI Academic Advisor (Transcript Analysis)
export const generateAcademicInsights = async (
  studentName: string,
  courses: unknown[],
  gpa: string
): Promise<string> => {
  try {
    const result = await getProxy()({ action: "generateAcademicInsights", studentName, courses, gpa });
    return result.data.text ?? "";
  } catch (error) {
    console.error("Advisor Error:", error);
    return "Unable to generate insights at this time.";
  }
};

// 4. AI Announcement Drafter
export const draftAnnouncement = async (
  rawInput: string,
  tone: "FORMAL" | "URGENT" | "FRIENDLY" | "STRICT",
  senderRole: string,
  audience: string
): Promise<{ title: string; body: string }> => {
  try {
    const result = await getProxy()({ action: "draftAnnouncement", rawInput, tone, senderRole, audience });
    if (!result.data.text) throw new Error("No content returned");
    return JSON.parse(result.data.text);
  } catch (error) {
    console.error("Announcement Draft Error:", error);
    throw new Error("Failed to draft announcement.");
  }
};
