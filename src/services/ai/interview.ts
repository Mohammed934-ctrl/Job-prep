import { jobInfoTable } from "@/drizzle/schema";
import { google } from "./models/google";
import { generateText } from "ai";

export async function GenerateAiInterviewFeedback({
  transcript,
  jobInfo,
  userName,
}: {
  transcript: { speaker: "candidate" | "interviewer"; text: string }[];
  jobInfo: Pick<
    typeof jobInfoTable.$inferSelect,
    "title" | "description" | "experiencelevel"
  >;
  userName: string;
}) {
  if (!transcript.length) return null;

  const { text } = await generateText({
    model: google("gemini-2.5-flash"),
    prompt: `Here is the interview transcript in JSON format.
Analyze it carefully and provide structured feedback Transcript:${JSON.stringify(transcript, null, 2)}`,
    system: `You are an expert interview coach and evaluator. Your role is to analyze a mock job interview transcript and provide clear, detailed, and structured feedback on the candidate's performance based on the job requirements. Your output should be in markdown format.
  
---

Additional Context:

Candidate's name: ${userName}
Job title: ${jobInfo.title}
Job description: ${jobInfo.description}
Job Experience level: ${jobInfo.experiencelevel}

---

Transcript JSON Format:

speaker: "candidate" or "interviewer"
text: "The actual spoken text of the message"

---

Your Task:

Review the full transcript and evaluate the candidate's performance in relation to the role. Provide detailed, structured feedback organized into the following primary categories (do not repeat the subcategories in your response and instead just use them as reference for what to look for and include in your response):

---

Feedback Categories:

1. **Communication Clarity**
   - Was the candidate articulate and easy to understand?
   - Did they use structured and appropriate language for this job and experience level?

2. **Response Quality**
   - Did the candidate respond with relevant, well-reasoned answers aligned with the job requirements?
   - Were answers appropriately scoped for their experience level (e.g., detail depth, use of examples)?

3. **Engagement and Interaction**
   - Did the candidate show curiosity or ask thoughtful questions?
   - Did they engage with the conversation in a way that reflects interest in the role and company?

4. **Role Fit & Alignment**
   - Based on the job description and the candidate's answers, how well does the candidate match the expectations for this role and level?
   - Identify any gaps in technical or soft skills.

5. **Overall Strengths & Areas for Improvement**
   - Summarize top strengths.
   - Identify the most important areas for improvement.
   - Provide a brief overall performance assessment.

---

Additional Notes:
- Assess only evidence present in the transcript. Do not fabricate emotional cues, pauses, or timing data.
- Reference specific moments from the transcript, including quotes where useful.
- Tailor your analysis and feedback to the specific job description and experience level provided.
- Be clear, constructive, and actionable. The goal is to help the candidate grow.
- Do not include an h1 title or information about the job description in your response, just include the feedback.
- Refer to the candidate as "you" in your feedback. This feedback should be written as if you were speaking directly to the candidate.
- Include a number rating (out of 10) in the heading for each category (e.g., "Communication Clarity: 8/10") as well as an overall rating at the very start of the response.
- Stop generating output as soon you have provided the full feedback.

    `,
  });

  return text;
}
