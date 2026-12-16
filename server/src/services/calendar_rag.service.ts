import { AIManager } from "../utils/ai_manager";

export interface CalendarExtractionOptions {
  customGuidelines?: string;
  includeHolidays?: boolean;
}

export class CalendarRagService {
  static async extractEventsFromDocument(
    fileBuffer: Buffer,
    mimetype: string,
    options?: CalendarExtractionOptions,
  ): Promise<any[]> {
    const includeHolidays = options?.includeHolidays === true;
    const sanitizedGuidelines = typeof options?.customGuidelines === "string"
      ? options.customGuidelines.replace(/[<>]/g, "").trim().slice(0, 800)
      : "";

    const guidelinesBlock = sanitizedGuidelines
      ? `\n\nCOLLEGE FORMAT & GUIDELINE HINTS (apply strictly when interpreting headers, exam names, tracks, or term rules without altering the JSON schema):\n<COLLEGE_GUIDELINES>\n${sanitizedGuidelines}\n</COLLEGE_GUIDELINES>`
      : "";

    const holidayRule = includeHolidays
      ? `CRITICAL RULE 2: INCLUDE HOLIDAYS. Extract public, national, religious, restricted, and gazetted holidays alongside academic events using category "HOLIDAY" and "isHoliday": true.`
      : `CRITICAL RULE 2: DO NOT EXTRACT HOLIDAYS. Unless explicitly instructed otherwise inside guidelines, strictly ignore standalone public, national, religious, or gazetted holidays (e.g. Diwali, Christmas, Janmashtami, Muharram, Independence Day).`;

    const categoryEnumLine = includeHolidays
      ? `EXAM | LAB_EXAM | COMMENCEMENT | VACATION | FEST | HOLIDAY | OTHER`
      : `EXAM | LAB_EXAM | COMMENCEMENT | VACATION | FEST | OTHER`;

    const holidayEnumDoc = includeHolidays
      ? `\n- HOLIDAY (for public, national, gazetted, or restricted holidays — set "isHoliday": true)`
      : "";

    const response = await AIManager.generateContent({
      model: "gemini-3.8-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `You are an expert adaptive academic-calendar document parser. Analyze the attached academic calendar and extract all academic events into a strict JSON structure.

CRITICAL RULE 1: If the calendar contains a table or sections with columns/blocks for different semesters or cohorts (e.g., "I Sem", "III and V Sem", "VII Sem", "Odd/Even"), segregate the events into separate objects in the JSON array, one per cohort/semester block. DO NOT merge distinct semester tracks into a single generic group.

${holidayRule}

CRITICAL RULE 3: When reading dates from a multi-column monthly grid or table, trace each row and column carefully so dates come from the matching month/cohort column rather than margin row indices or adjacent columns. Always format dates as YYYY-MM-DD.

CRITICAL RULE 4: Sort all events in chronological order by startDate within each targetSemester array.${guidelinesBlock}

Categorize each event strictly into one of the following ENUM values:
- EXAM (for mid-terms, end-semester, cycle tests, absentee/supplementary exams, etc.)
- LAB_EXAM (for practicals, lab demos, viva, lab exams)
- COMMENCEMENT (for start/resumption of classes, registration, orientation, fee verification)
- VACATION (for mid-semester breaks, winter/summer student vacations)
- FEST (for cultural, technical, or sports festivals)${holidayEnumDoc}
- OTHER (for anything else like deadlines, last teaching day, etc.)

Return a valid JSON array matching this exact schema. Do not output anything else.
[
  {
    "targetSemester": "String (e.g., 'Semester 1', 'Semester 2', 'Odd Semester (III & V)', etc.)",
    "events": [
      {
        "title": "String (The name of the event)",
        "startDate": "YYYY-MM-DD",
        "endDate": "YYYY-MM-DD",
        "category": "${categoryEnumLine}",
        "isHoliday": false
      }
    ]
  }
]`
            },
            {
              inlineData: {
                data: fileBuffer.toString("base64"),
                mimeType: mimetype === "application/octet-stream" ? "application/pdf" : mimetype
              }
            }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json",
        temperature: 0.1,
        thinkingConfig: {
          thinkingBudget: 0
        }
      }
    });

    const rawText = typeof response.text === "function" ? response.text() : (response.text || "");
    const cleanedText = rawText.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
    if (!cleanedText) {
      throw new Error("AI returned an empty calendar extraction response.");
    }
    const parsed = JSON.parse(cleanedText);
    if (!Array.isArray(parsed)) {
      throw new Error("AI calendar response did not match the expected array structure.");
    }

    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
    const normalizedGroups: any[] = [];
    for (const group of parsed) {
      if (!group || typeof group !== "object") continue;
      const targetSemester = String(group.targetSemester || "Academic Schedule").trim();
      const rawEvents = Array.isArray(group.events) ? group.events : [];
      const cleanEvents = rawEvents
        .map((evt: any) => {
          if (!evt || !evt.title) return null;
          const sDate = String(evt.startDate || "").trim().slice(0, 10);
          if (!isoDateRe.test(sDate) || isNaN(new Date(sDate).getTime())) return null;
          let eDate = String(evt.endDate || sDate).trim().slice(0, 10);
          if (!isoDateRe.test(eDate) || isNaN(new Date(eDate).getTime()) || eDate < sDate) {
            eDate = sDate;
          }
          const cat = String(evt.category || "OTHER").toUpperCase();
          return {
            title: String(evt.title).trim(),
            startDate: sDate,
            endDate: eDate,
            category: cat,
            isHoliday: Boolean(evt.isHoliday || cat === "HOLIDAY" || cat === "RESTRICTED_HOLIDAY"),
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

      if (cleanEvents.length > 0) {
        normalizedGroups.push({ targetSemester, events: cleanEvents });
      }
    }

    return normalizedGroups;
  }
}
