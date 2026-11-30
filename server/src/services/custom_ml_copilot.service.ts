import path from "path";
import fs from "fs";
import { AIManager } from "../utils/ai_manager";
import { EmailService } from "./email.service";
import { AttendanceService } from "./attendance.service";
import { prisma } from "../lib/prisma";

export type IntentType =
  | "CHIT_CHAT"
  | "APP_FAQ"
  | "POLICY_RAG"
  | "SUBMIT_FEEDBACK"
  | "NAVIGATE_APP"
  | "UPDATE_SETTINGS"
  | "TIMETABLE_QUERY"
  | "FORECAST_SIMULATION"
  | "TRIGGER_REPORT"
  | "MARK_ATTENDANCE"
  | "SHIFT_TIMETABLE"
  | "MODIFY_SUBJECTS"
  | "MODIFY_TARGET"
  | "SIMULATE_ATTENDANCE"
  | "ADD_EXTRA_CLASS"
  | "ADD_TIMETABLE_SLOT"
  | "REMOVE_TIMETABLE_SLOT"
  | "SWAP_TIMETABLE_DAYS"
  | "SHIFT_TIMETABLE_DAY"
  | "MANAGE_ASSIGNMENTS"
  | "KNOWLEDGE_BASE"
  | "OUT_OF_SCOPE";

export interface ActionPayload {
  id: string;
  type: string;
  category: "SAFE" | "DESTRUCTIVE";
  isDestructive: boolean;
  requiresConfirmation: boolean;
  target: string;
  description: string;
  impact: string;
  payload: Record<string, any>;
}

export const ActionPolicyMatrix = {
  // Safe Actions (Tier 1)
  NAVIGATE: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  READ_STATS: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  FILTER_VIEW: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  SET_SIMULATION_PREVIEW: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  SWITCH_THEME: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  SHARE_APP: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  CHANGE_REMINDER_FREQUENCY: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  CHANGE_SUMMARY_TIME: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  CHANGE_CLASS_REMINDER_OFFSET: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  UPDATE_TIMETABLE_ALERTS: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  MARK_ATTENDANCE: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  TRIGGER_REPORT: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },
  SUBMIT_FEEDBACK: { category: "SAFE" as const, isDestructive: false, requiresConfirmation: false },

  // Destructive Actions (Tier 2)
  REMOVE_SUBJECT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  UPDATE_SUBJECT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  DROP_SUBJECT_FROM_TIMETABLE: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  REMOVE_ATTENDANCE: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  MARK_FULL_DAY_OFF: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  ADD_EXTRA_CLASS: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  ADD_TIMETABLE_SLOT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  REMOVE_TIMETABLE_SLOT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  SWAP_TIMETABLE_DAYS: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  SHIFT_TIMETABLE_DAY: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  SHIFT_TIMETABLE_SLOT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  ADD_SUBJECT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  CHANGE_TARGET: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  CHANGE_GLOBAL_TARGET: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  ADD_ASSIGNMENT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  MARK_ASSIGNMENT_COMPLETED: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
  DELETE_ASSIGNMENT: { category: "DESTRUCTIVE" as const, isDestructive: true, requiresConfirmation: true },
};

export interface CopilotResponse {
  intent: IntentType;
  reply: string;
  response: string;
  citations: string[];
  actions: ActionPayload[];
  requiresConfirmation?: boolean;
  simulation?: {
    subjectId?: string;
    subjectName?: string;
    skipCount: number;
    currentAttended: number;
    currentTotal: number;
    projectedPercentage: number;
    targetPercentage: number;
  };
  semesterProjection?: {
    skipCountPerSubject: number;
    endDate: string;
    subjects: {
      subjectId: string;
      subjectName: string;
      remainingClasses: number;
      projectedPercentage: number;
      targetPercentage: number;
    }[];
  };
}

export interface SubjectContext {
  id: string;
  name: string;
  code?: string;
  target?: number;
  attended?: number;
  total?: number;
  percentage?: number;
  remainingClasses?: number;
}

export interface CopilotContext {
  userId?: string;
  userName?: string;
  userEmail?: string;
  userBirthday?: string;
  appVersion?: string;
  sessionId?: string;
  deviceMeta?: {
    mobileName?: string | null;
    appVersion?: string | null;
    location?: string | null;
    os?: string | null;
    browser?: string | null;
  };
  activeSemesterId?: string;
  semesterName?: string;
  startDate?: string;
  endDate?: string;
  commencementDate?: string;
  lastWorkingDay?: string;
  overallPercentage?: number;
  targetPercentage?: number;
  totalAttended?: number;
  totalClasses?: number;
  currentRoute?: string;
  selectedItems?: any[];
  localTime?: string;
  subjects?: SubjectContext[];
  timetable_slots?: any[];
  historyLogs?: any[];
  calendarEvents?: any[];
  assignments?: any[];
  history?: Array<{ role: string; content?: string; text?: string }>;
}

export interface OrdinanceRecord {
  id: string;
  part: string;
  section: string;
  title: string;
  keywords: string[];
  text: string;
}

// Default embedded IIIT Una ordinances to guarantee 100% offline self-containment
const EMBEDDED_ORDINANCES: OrdinanceRecord[] = [
  {
    id: "ord_1",
    part: "ORDINANCES",
    section: "O.1 - O.6",
    title: "General Ordinances for B.Tech & B.Tech (Honors)",
    keywords: ["academic session", "semesters", "admission", "JEE Mains", "JoSAA", "CSAB", "duration", "honors", "senate"],
    text: "O.1 Each academic session is divided into two regular semesters (Odd: mid July-Nov, Even: Jan-mid May) and two vacation semesters (winter ~4 weeks, summer ~8 weeks), following a Senate approved schedule.\nO.2 Admission to B.Tech. Degree program is made from qualified candidates of JEE (Mains) through CSAB and JoSAA.\nO.3 Admission to a particular branch of study is decided by JoSAA.\nO.4 Duration of B.Tech / B.Tech (Honors) is minimum 8 semesters (4 years) and maximum 12 semesters (6 years / max period 7 years under Reg 2.3).\nO.5 Students can opt for B.Tech. (Honors) at the end of the 4th semester subject to Senate conditions.\nO.6 Award of B.Tech / B.Tech (Honors) degree shall be in accordance with Senate approved regulations."
  },
  {
    id: "reg_1_2",
    part: "PART A: ACADEMIC RULES",
    section: "1 & 2",
    title: "Eligibility for Admission & Duration of Program",
    keywords: ["admission eligibility", "reservation", "SC", "ST", "OBC", "PwD", "EWS", "cancellation of admission", "duration", "maximum period", "7 years"],
    text: "1.1 Admission is as per MHRD/MoE guidelines with reservations for SC, ST, OBC, PwD, EWS.\n1.2 Admissions made in odd semester at 1st year level based on JEE (Mains) rank via JoSAA.\n1.3 If misinformation or unfulfilled requirements are found at any time, admission can be cancelled by Senate.\n1.4 Institute reserves right to cancel admission on grounds of indiscipline or misconduct. Medical fitness is required.\n2.1 Duration: 4 academic years (8 regular semesters of ~20 weeks each: Odd Sem mid-July to Nov, Even Sem Jan to mid-May, winter break ~4 weeks, summer break ~8 weeks).\n2.3 Maximum period for completion of B.Tech. program is seven (7) years."
  },
  {
    id: "reg_3_4",
    part: "PART A: ACADEMIC RULES",
    section: "3 & 4",
    title: "Fee Structure & Programs of Study",
    keywords: ["fee structure", "payment window", "fee deadline", "June 30", "December 31", "bank loan", "programs of study"],
    text: "3.1 Fee structure is decided by competent authority.\n3.2 Fee Payment Window:\n- Odd Semester: 1 - 30 June (Deadline: 30 June).\n- Even Semester: 1 - 31 December (Deadline: 31 December).\nAll students, including those availing bank loans, must pay fees by the deadline.\n4. B.Tech degree programs are offered in specializations specified by engineering schools as per UG curriculum."
  },
  {
    id: "reg_5_structure",
    part: "PART A: ACADEMIC RULES",
    section: "5.1 - 5.3",
    title: "Structure of Program & Credit Distribution",
    keywords: ["credits", "major", "minor", "project", "internship", "honors credits", "160 credits", "172 credits", "NPTEL", "SWAYAM", "MOOCs"],
    text: "5.1 Credit Distribution for regular B.Tech (Total: 160 Credits):\n1. Major (Core): 75 credits\n2. Minor (Stream): 18 credits\n3. Multi-disciplinary: 19 credits\n4. Ability Enhancement: 9 credits\n5. Skill Enhancement: 16 credits\n6. Value Added Courses: 8 credits\n7. Project: 15 credits (Semesters VI, VII, VIII)\n8. Internship: 10 credits (VIII semester in lieu of project requirements for eligible students)\nTotal for Regular B.Tech = 160 Credits.\nHonours/Online Optional Courses: 12 credits.\nTotal for B.Tech with Honors = 172 Credits.\n5.3 Interdisciplinary projects allowed (max 3 students team across departments with HoD permission). Elective withdrawal allowed within 2 weeks from semester start.\nHonors Eligibility: GPA >= 8.5 in each of the first four semesters. Must maintain GPA >= 8.5 across all 8 semesters. NPTEL/SWAYAM courses must be passed with Elite or above certificate."
  },
  {
    id: "reg_5_minor",
    part: "PART A: ACADEMIC RULES",
    section: "5.4 - 5.6",
    title: "Minor Degree Rules & Eligibility",
    keywords: ["minor degree", "minor track", "minor eligibility", "CGPA 7.5", "4th semester", "18-20 credits", "one attempt", "extra credit"],
    text: "5.4 Minor Degree:\n- Ordered sequence of 5 courses (18-20 credits) in a domain outside the major discipline, spread from 4th to 8th semester.\n- Credits earned in Minor are in addition to 160 major credits.\n5.5 Eligibility for Minor:\n- Registration in 4th semester for students with CGPA >= 7.5 up to 3rd semester, with all courses passed in ONE attempt without grace.\n- Maximum ONE Minor track allowed.\n5.6 Minor Degree Award Rules:\n- Must complete all courses in the chosen minor track in ONE attempt.\n- If student fails any minor course, minor registration ceases (not eligible for minor degree, but regular degree unaffected; passed credits recorded as Extra Credits on mark sheet).\n- Minor degree must be completed simultaneously with major degree (cannot be earned later).\n- Separate CGPAs are calculated and mentioned on mark sheet for Major and Minor."
  },
  {
    id: "reg_5_7_course_plan",
    part: "PART A: ACADEMIC RULES",
    section: "5.7",
    title: "Course Plan & Assessments",
    keywords: ["course plan", "course outcomes", "assessments", "compensation assessment", "absentee assessment", "class committee"],
    text: "5.7 Course Plan:\n- Details course overview, objectives, outcomes, teaching-learning activities, assessment methods, and compensation policy.\n- Number of assessments per course ranges from 4 to 6 (group tasks, quizzes, assignments, open book tests, lab exercises, mini-projects, end-semester exam).\n- Students missing an assessment for genuine/emergency reasons may be granted ONE compensation assessment as per absentee schedule.\n- Approved by Class Committee (CC) chairperson and HoD."
  },
  {
    id: "reg_6_attendance",
    part: "PART A: ACADEMIC RULES",
    section: "6.1 - 6.10",
    title: "Attendance Policy, Mandatory 75%, Shortage Grades (L & R), Leave Rules & On-Duty",
    keywords: ["attendance", "75%", "minimum attendance", "mandatory attendance", "L grade", "R grade", "55%", "shortage attendance", "medical leave", "9 days leave", "5% relaxation", "70%", "on-duty", "6 weeks absence", "sports leave", "interview on-duty", "CCPD"],
    text: "6.1 Mandatory Requirement: 75% attendance is mandatory for all courses (except in cases of medical/sports/institute representing, etc.).\n6.2 Consequence of Shortage: Students having less than 75% attendance in any course SHALL NOT BE PERMITTED to appear for the end semester examination in that course.\n6.3 Continuous Assessment: Minimum 75% attendance required to be eligible for continuous assessment exams.\n6.4 Shortage Attendance Grades:\n- 55% to 75% Attendance: Awarded 'L' Grade (Lack of Attendance). The student must complete the attendance criteria by attending required classes before course instructor during semester breaks (if offered) and get an attendance completion certificate to appear in the supplementary exam.\n- Less than 55% (<55%) Attendance: Awarded 'R' Grade (Redo). The student MUST re-register for the course in the next academic year and repeat the entire course.\n6.5 Short Duration Absence (up to 9 days):\n- For absence of maximum 9 days (inclusive of prefixing and suffixing weekends), submit leave application to concerned HoD with supporting documents.\n- HoD shall grant leave. Consolidated attendance is calculated by REMOVING this period of leave (denominator reduced). Admissible ONCE per semester.\n6.6 Long Duration Absence (> 9 days):\n- Prior application through HoD to Dean-Academic Affairs with supporting documents.\n- Granted if aggregate attendance was at least 75% at time of applying.\n- If permitted student's attendance still remains below 75%, a 5% relaxation may be granted (lowering requirement to 70%).\n6.7 Unnotified Absence > 6 Weeks: If absent for more than 6 weeks without notifying Dean-Academic Affairs, registration for that semester stands CANCELLED.\n6.8 On-Duty (OD) Attendance: Representing the Institute in approved extracurriculars (Sports, Games, Cultural meets, Seminars, Workshops, Conferences, CCPD Interviews, NCC/NSS Camps) is considered 'on-duty' with prior HoD permission. Period of absence is COUNTED AS 'PRESENT' for attendance computation.\n6.10 Elective Change: Marked absent in newly registered elective for duration of attending classes in previously registered elective."
  },
  {
    id: "reg_7_8_9",
    part: "PART A: ACADEMIC RULES",
    section: "7, 8, 9",
    title: "Faculty Mentor, Registration & Class Committee",
    keywords: ["faculty mentor", "STAR records", "registration", "enrolment", "class committee", "meetings", "chairperson"],
    text: "7. Faculty Mentor (FM): Assigned in 1st year, guides student until graduation, meets 2-3 times/semester, maintains Student Appraisal Records (STAR).\n8. Registration & Enrolment: First working day of every semester is registration day. Must clear all dues (Institute, Hostel, Library) to be eligible for enrolment.\n9. Class Committee (CC):\n- Constitution: Chairperson (faculty not teaching that class), all course teachers, and 4 nominated student members.\n- Meets 3 times per semester: 1st meeting within 1 week of semester start; 2nd meeting after 6 weeks; 3rd meeting after 10 weeks to review feedback and assessment progress."
  },
  {
    id: "reg_10_assessment",
    part: "PART A: ACADEMIC RULES",
    section: "10.1 - 10.4",
    title: "Assessment Procedure, Theory & Lab Weightages, Integrated Courses & Projects",
    keywords: ["assessment weightage", "theory weightage", "lab weightage", "mid-term exam", "end semester exam", "continuous assessment", "integrated course", "project evaluation", "viva-voce"],
    text: "10.1 Typical Assessment Weightages:\nA. Theory Courses (100%):\n- Continuous Assessment (quizzes/tests/assignments, min 2): 20%\n- Mid-Term Examination (90 minutes): 30%\n- End-Semester Examination (180 minutes): 50%\nB. Lab Courses (100%):\n- Continuous Assessment (programming/demos/assignments, min 2): 40%\n- Lab File / Record: 10%\n- End-Semester Exam / Viva (180 minutes): 50%\n10.2 Integrated Courses (Theory + Lab):\n- Evaluation based on credit ratio (e.g., for 4-credit 3-0-2 course, Lab is 25% and Theory is 75%).\n10.4 Project Work Evaluation:\n- Evaluated by Project Monitoring Committee (PMC: HoD/nominee, coordinator, guide).\n- Continuous supervisor assessment: 20%\n- Mid-Semester Review (6-8 weeks from start): 40%\n- Final Viva-Voce: 40% (with internal/external examiner from IISc/IITs/NITs/IIITs/Govt labs)."
  },
  {
    id: "reg_11_12_13_grading",
    part: "PART A: ACADEMIC RULES",
    section: "11, 12, 13",
    title: "Grading System, Relative vs Absolute, Passing 30% End-Sem Rule, Supplementary Exams",
    keywords: ["grading system", "letter grades", "grade points", "relative grading", "absolute grading", "30% end-sem minimum", "passing criteria", "cut-off", "mean", "supplementary examination", "ABS", "I grade", "M grade", "PAC"],
    text: "11. Absentee Assessment: Genuine reasons get compensation test. End-sem absence results in 'ABS' grade and loss of weightage.\n12. Performance Analysis Committee (PAC): Meets within 7 days of last exam to finalize grade ranges and submit to Dean Academic.\n13. Grading System:\n- Letter Grades & Grade Points: S (10 - Outstanding), A (9 - Excellent), B (8 - Very Good), C (7 - Good), D (6 - Average), E (5 - Marginal), I (0 - Incomplete), L (Lack of Attendance), R (Redo Course), M (Malpractice), ABS (Absent).\n- Relative Grading: Followed for classes with >= 30 students. Passing cut-off is X_bar / 2 (half of class mean). Students scoring above cut-off placed in top 6 bands (S to E: 10%, 15%, 25%, 25%, 15%, 10% typically). Below cut-off gets 'I' grade.\n- Absolute Grading: Used if class strength < 30 students: S (>=85), A (75-84), B (65-74), C (55-64), D (45-54), E (35-44), I (<=34).\n- MANDATORY 30% PASS CRITERIA: A student MUST score at least 30% marks in the End-Semester Examination to be awarded any passing grade. Scoring <30% in end-sem results in an 'I' grade automatically.\n- Supplementary Examinations: Conducted 1 week prior to registration of next semester for students with 'I', 'L', 'M', and 'ABS' grades."
  },
  {
    id: "reg_14_15_16_17_18_19",
    part: "PART A: ACADEMIC RULES",
    section: "14 - 19",
    title: "Transparency, Re-evaluation, Break of Study, SGPA/CGPA & Degree Requirements",
    keywords: ["revaluation", "re-evaluation", "answer scripts", "temporary break of study", "SGPA", "CGPA", "B.Tech degree eligibility", "honors degree eligibility", "CGPA 5", "CGPA 8.5"],
    text: "14. Transparency in Assessment: Students can review evaluated answer scripts within 2 weeks of reopening. Answer scripts retained for 2 academic years for audit.\n15. Temporary Break of Study: Allowed with Dean Academic approval on HoD recommendation. Governed by rules in force upon rejoining.\n16. SGPA & CGPA Calculation:\n- SGPA = (Sum of Credits * Grade Points) / (Total Semester Credits)\n- CGPA = (Sum of Credits * Grade Points for all courses) / (Total Accumulated Credits)\n17. B.Tech Degree Eligibility Requirements:\n- Earn minimum prescribed total credits (160 credits).\n- Minimum CGPA of 5.0.\n- No outstanding dues (Institute, Library, Hostels).\n- No pending disciplinary actions.\n18. B.Tech (Honors) Degree Eligibility Requirements:\n- SGPA >= 8.0 in first four semesters.\n- Completed 4 additional approved MOOC/NPTEL courses (3 credits each = 12 credits) starting from 5th semester.\n- SGPA >= 8.5 from 5th to 8th semesters.\n- Overall CGPA >= 8.5 across all semesters.\n- No backlogs and no disciplinary actions."
  },
  {
    id: "reg_20_21_22_23_24",
    part: "PART A: ACADEMIC RULES",
    section: "20 - 24",
    title: "Exam Conduct, Malpractices, Penalties, Appellate Committee & Scholarships",
    keywords: ["malpractice", "exam hall rules", "cheating", "impersonation", "mobile phones", "M grade", "debarring", "rustication", "appellate committee", "scholarship"],
    text: "20. Exam Conduct: Strict discipline. Disciplinary committee handles academic dishonesty.\n21. Malpractice Rules & Punishments:\n- Taking answer booklet outside: 'M' Grade in subject.\n- Verbal communication after 1 warning: Answer script taken away, asked to leave hall.\n- Possession of unauthorized material / mobile phones / programmable calculators / copying: Zero marks in continuous eval; 'I' Grade in end-sem (eligible for makeup).\n- Possession/exchange of another candidate's answer book: Zero marks & 'I' Grade in subject.\n- Misbehavior, threatening invigilator, repeated offences: Cancellation of all theory exams in semester + debarred for 1 year (2 semesters).\n- Impersonation: Handed over to police; cancellation of all exams + debarred for 2 years for both impersonator and candidate.\n- Physical assault: RUSTICATION from Institute.\n22. Certificate Retention Fee charged as per norms.\n23. Academic Appellate Committee: Dean Academics (Convener), Dean Student Welfare, HoD.\n24. Scholarships: Institute does not offer direct institute scholarship; students can avail Central/State Govt scholarships."
  },
  {
    id: "reg_part_b_hostel_1_4",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "1 - 4",
    title: "Hostel Management, Accommodation, Allotment & Exemption",
    keywords: ["hostel management", "accommodation", "room allocation", "vacation stay", "PhD hostel", "allotment", "exemption from hostel"],
    text: "1. Hostel Management: Managed by Hostel Administration Committee (HAC) including Chief Warden, Warden, Assistant Warden, Caretaker, and Student Secretaries (Hostel, Cultural, Sports, Mess).\n2. Accommodation: Available to B.Tech students during working academic year only. Must vacate rooms before vacations (unless permission granted for project/institute work). PhD scholars get hostel up to max 5 years.\n3. Conditions of Allotment: Personal Data Form with parent contact required. Standard room inventory: cot, table, chair, ceiling fan, tube light. Room changes not permitted normally. Room vacating slip in triplicate.\n4. Exemption from Residence: Married/Research/QIP scholars provided campus quarters are exempted. Day scholars/exemption granted by Chief Warden if shortage of rooms."
  },
  {
    id: "reg_part_b_hostel_code_conduct",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "5.1 - 5.12",
    title: "Hostel Code of Conduct, Girls In-Timing (10:00 PM), Room Upkeep & Property Damage",
    keywords: ["hostel code of conduct", "girls in-timing", "10:00 PM", "curfew", "ID cards", "room maintenance", "furniture", "property damage", "damage fine"],
    text: "5.1 Maintain courteous behavior inside and outside campus.\n5.2 Must carry valid Institute ID card at all times.\n5.3 Keep rooms and common areas clean. No pasting/scribbling on walls.\n5.4 Girls In-Timing: All girl students must be inside the hostel before 10:00 PM. Prior permission from Warden required to stay away during weekends/holidays.\n5.5 - 5.11 Room upkeep is personal responsibility. No screening pirated/unlicensed movies. Damage to room/furniture recovered from occupants or collective fine on hostel. No moving furniture or tampering with electrical fittings.\n5.12 Must sign Hostel Upkeep Undertaking form."
  },
  {
    id: "reg_part_b_ragging",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "5.13 - 5.14",
    title: "Anti-Ragging Regulations, UGC Guidelines & Severe Punishments",
    keywords: ["ragging", "anti-ragging", "UGC regulations", "punishment for ragging", "suspension", "expulsion", "rustication", "FIR", "first year hostel separate"],
    text: "5.13 Ragging is totally banned and a criminal offence under IPC & UGC Regulations 2009.\n5.14 Definition of Ragging: Any conduct teasing, handling with rudeness, rowdism, causing psychological harm, physical abuse, extortion, forced acts, or disrupting academic activity of freshers.\n- Protection for Informants: Students reporting ragging are protected.\n- 1st Year Protection: First year UG students are lodged in separate fenced hostels; seniors are strictly denied entry.\n- Punishments for Ragging:\n  i) Suspension from classes and academic privileges.\n  ii) Withholding scholarships/fellowships.\n  iii) Debarring from tests/exams.\n  iv) Withholding results.\n  v) Debarring from representing institute in sports/meets.\n  vi) Suspension/expulsion from hostel.\n  vii) Cancellation of admission.\n  viii) Rustication for 1 to 4 semesters.\n  ix) Expulsion from institute & debarring from admission to other institutions, plus collective punishment if culprits not identified."
  },
  {
    id: "reg_part_b_drugs_appliances_vehicles",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "5.15 - 9.18",
    title: "Smoking/Alcohol Ban, Electrical Appliances Ban, Vehicle Ban, Guests & Responsibilities",
    keywords: ["alcohol ban", "smoking ban", "drugs", "substance abuse", "electrical appliances", "heaters banned", "cooking forbidden", "powered vehicles banned", "guests", "visitors", "campus timing 10:00 PM"],
    text: "5.15 Smoking, Alcohol & Narcotics: STRICTLY PROHIBITED in campus and hostels. Possession or consumption leads to IMMEDIATE EXPULSION from hostel and RUSTICATION from Institute. Entire campus is a smoke-free zone.\n6. Guests & Visitors: Guest stay max 1 week with prior Warden approval on payment. No overnight guests in student rooms. Men visiting women's hostel and vice-versa is strictly restricted.\n8. Appliances & Cooking: Electric heaters, immersion rods, electric stoves, and electric irons are FORBIDDEN in rooms. Private cooking in rooms is strictly forbidden (appliances confiscated + fine).\n9. Collective Responsibilities:\n- Powered vehicles (bikes/cars) for students are COMPLETELY BANNED on campus. Violating vehicles will be confiscated until course completion with heavy penal charges.\n- Cycles must be parked in designated parking only.\n- Students going outside should return to campus before 10:00 PM.\n- No picnics without Dean Student Welfare permission. No organizing unauthorized meetings/functions."
  },
  {
    id: "reg_part_b_mess_rules",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "11.1 - 11.29",
    title: "Mess Rules, Compulsory Dining, Rebate / Reduction Policy (N-2 Days)",
    keywords: ["mess rules", "mess reduction", "mess rebate", "N-2 days", "mess fees", "medical mess reduction", "3 days in advance", "food waste", "self service"],
    text: "11. Mess Rules:\n11.1 All hostel residents must be members of a hostel mess. Must carry ID card & mess card.\n11.2 Permanent membership for semester. Mess change only for 2nd year UG onwards senior boys.\n11.9 - 11.10 Self-service system; unlimited food except special items. No wasting food.\n11.21 No food or utensils (plates, spoons, tumblers) allowed outside mess/in rooms (unless sick with Medical Officer certificate).\n11.11 - 11.17 Mess Reduction (Rebate) Policy:\n- Admissible Grounds: Approved study holidays/semester vacations, HoD-recommended sports/competitions/educational tours, placement interviews/internships, hospitalization due to serious illness.\n- Application Deadline: Apply in prescribed form 3 DAYS IN ADVANCE forwarded by Warden, and sign the Mess Leaving Register.\n- Calculation Formula: Entitled to reduction ONLY for (N - 2) days, where N is the total number of days absent from the mess.\n- Medical Leave from native place: Must intimate Mess Manager by post before holiday expiry with doctor's certificate (Civil Asst Surgeon or higher).\n11.20 Cooking in rooms is strictly forbidden."
  },
  {
    id: "reg_part_b_roll_call_1st_year",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "13 & 14",
    title: "Roll Call Extension (till 11:00 PM) & First Year UG Hostel Special Rules",
    keywords: ["roll call extension", "11:00 PM", "club extension", "festival extension", "first year rules", "9:30 PM entry", "10:00 PM roll call", "no birthday party", "no terrace", "dress code", "senior hostel visit banned"],
    text: "13. Roll Call Extension Rules:\n- Extension granted for club work and festival teams till 11:00 PM (conducted in Admin building).\n- Apply to Warden before 4:00 PM on the day with staff advisor permission letter.\n- Girls roll call extension after 10:00 PM uses biometric system and intimation to warden & parents. (Min 3 girls per club/team).\n14. Special Rules for ALL First Year UG Hostels:\n14.1 Must enter hostel before 9:30 PM. Latecomers banned from outings for 1 week (doubled on repetition).\n14.2 Compulsory roll call by 10:00 PM.\n14.3 Maintain silence after 10:00 PM.\n14.4 Mandatory entry in IN/OUT register when leaving campus.\n14.5 No tobacco/alcohol/drugs.\n14.7 No corridor games except indoor board games (chess/carrom).\n14.8 Birthday parties and celebrations inside hostel are NOT ALLOWED.\n14.9 Hostel terrace is strictly out of bounds.\n14.12 Dress Code: Sleeveless dress is NOT permitted in the mess.\n14.13 Anti-Ragging Separation: First year students are STRICTLY PROHIBITED from visiting senior hostels. Violators face suspension from hostel."
  },
  {
    id: "reg_part_b_cells_discipline",
    part: "PART B: ADMINISTRATIVE & HOSTEL",
    section: "15 - 18 & Student Disciplinary Code",
    title: "Women's Cell (POSH), Grievance Cell, RTI, Reservation & Student Disciplinary Code",
    keywords: ["women's cell", "sexual harassment", "POSH Act 2013", "grievance cell", "RTI", "reservation cell", "disciplinary code", "sanctions", "suspension", "restitution", "expulsion", "appeal to senate", "police assistance"],
    text: "15. Women's Cell: Constituted under Sexual Harassment of Women at Workplace (Prevention, Prohibition, Redressal) Act 2013. Gender-neutral policy covering physical advances, sexual remarks, stalking, voyeurism, exhibitionism, offensive work environment. Criminal offences result in academic termination/suspension.\n16. Grievance Cell: Redresses student grievances, suggestion boxes, email to officer in-charge.\n17. RTI Cell: RTI Act 2005 compliance (www.iiitu.ac.in/rti.html).\n18. Reservation Cell: UGC/AICTE norms.\nSTUDENT CONDUCT & DISCIPLINARY CODE (Sections 1-15):\n- Applicable to all students across all campus activities.\n- Prohibited: Groupism, mobile phones in classrooms/labs/exam halls, anti-institutional/political agitations, strikes, gherao, damaging property, weapons/explosives, rash driving, unauthorized outsiders.\n- Sanctions:\n  * Minor: Formal warning letter.\n  * Major: Debarring from exams, Suspension (with loss of attendance for suspension period), Restitution (compensating property damage / physical injury), Forfeiture of caution deposit, Expulsion (permanent dismissal).\n- Functionaries: HoDs/Wardens impose minor sanctions; Dean Student Welfare recommends major sanctions; Director is ultimate authority for major sanctions.\n- Right to Appeal: Appeal against authority lies to Director; appeal against Director lies to Senate (Senate decision is final)."
  }
];

export class CustomMlCopilotService {
  private static isWarmedUp = false;
  private static ordinances: OrdinanceRecord[] = EMBEDDED_ORDINANCES;

  /**
   * Warmup method called on server startup to initialize service and ordinances
   */
  public static warmup(): void {
    if (this.isWarmedUp) return;
    try {
      const candidates = [
        path.resolve(process.cwd(), "ml-server/data/iiit_una_ordinances.json"),
        path.resolve(process.cwd(), "../ml-server/data/iiit_una_ordinances.json"),
        path.resolve(__dirname, "../../../ml-server/data/iiit_una_ordinances.json"),
        path.resolve(__dirname, "../../ml-server/data/iiit_una_ordinances.json"),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          const raw = fs.readFileSync(p, "utf8");
          this.ordinances = JSON.parse(raw);
          break;
        }
      }
    } catch {
      this.ordinances = EMBEDDED_ORDINANCES;
    }
    this.isWarmedUp = true;
    console.log(`[CustomMlCopilotService] Warmup completed. Gemini 3.8-Flash intent router initialized with ${this.ordinances.length} ordinances.`);
  }

  /**
   * Persists a feedback ticket with linked device, location, and app version diagnostics,
   * and dispatches the confirmation email receipt with those details attached.
   */
  private static async dispatchFeedbackTicket(
    context: CopilotContext,
    feedbackData: { type: string; issue: string; description: string },
  ): Promise<void> {
    const userEmail = context.userEmail || "";
    const userName = context.userName || "Student";

    let sessionRecord: any = null;
    if (context.userId) {
      try {
        sessionRecord = context.sessionId
          ? await prisma.refreshToken.findFirst({
              where: { id: context.sessionId, userId: context.userId },
              select: { os: true, browser: true, deviceType: true, location: true, ipAddress: true, userAgent: true },
            })
          : await prisma.refreshToken.findFirst({
              where: { userId: context.userId, expiresAt: { gt: new Date() } },
              orderBy: { lastActive: "desc" },
              select: { os: true, browser: true, deviceType: true, location: true, ipAddress: true, userAgent: true },
            });
      } catch {}
    }

    const mobileName =
      context.deviceMeta?.mobileName ||
      [sessionRecord?.browser || context.deviceMeta?.browser, sessionRecord?.os || context.deviceMeta?.os]
        .filter(Boolean)
        .join(" on ") ||
      null;
    const location =
      (sessionRecord?.location && sessionRecord.location !== "Unknown Location" ? sessionRecord.location : null) ||
      context.deviceMeta?.location ||
      null;
    const appVersion = context.deviceMeta?.appVersion || context.appVersion || null;

    if (context.userId) {
      await (prisma as any).feedback.create({
        data: {
          userId: context.userId,
          type: feedbackData.type,
          issue: feedbackData.issue,
          frequency: "once",
          description: feedbackData.description,
          email: userEmail || "anonymous@attendx.tech",
          deviceLogs: {
            linkedDevice: {
              mobileName,
              activeSession: sessionRecord,
            },
            workingLocation: {
              location,
              route: context.currentRoute || null,
            },
            appVersion,
            submittedAt: new Date().toISOString(),
          },
        },
      });
    }

    if (userEmail) {
      await EmailService.sendFeedbackReceipt(userEmail, userName, {
        ...feedbackData,
        mobileName,
        location,
        appVersion,
      });
    }
  }

  /**
   * Helper to construct schema-compliant Copilot actions conforming to ActionPolicyMatrix
   */
  public static createAction(
    type: string,
    payload: Record<string, any>,
    target: string,
    description: string,
    customImpact?: string
  ): ActionPayload {
    const policy = (ActionPolicyMatrix as Record<string, any>)[type] || {
      category: "SAFE" as const,
      isDestructive: false,
      requiresConfirmation: false,
    };
    const isDestructive = Boolean(policy.isDestructive);
    const requiresConfirmation = Boolean(policy.requiresConfirmation);
    const category = (policy.category || (isDestructive ? "DESTRUCTIVE" : "SAFE")) as "SAFE" | "DESTRUCTIVE";
    const impact =
      customImpact ||
      (isDestructive
        ? `Destructive action: Modifies or alters persistent academic data for ${target}.`
        : `Safe action: No persistent data loss.`);

    return {

      id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      type,
      category,
      isDestructive,
      requiresConfirmation,
      target,
      description,
      impact,
      payload,
    };
  }

  /**
   * Pre-computes a compact, O(1) General Context digest from the raw CopilotContext
   */
  public static buildGeneralContext(context: CopilotContext) {
    const now = context.localTime ? new Date(context.localTime) : new Date();
    const validNow = isNaN(now.getTime()) ? new Date() : now;
    const pad = (n: number) => String(n).padStart(2, "0");
    const todayIso = `${validNow.getFullYear()}-${pad(validNow.getMonth() + 1)}-${pad(validNow.getDate())}`;
    const todayDayIndex = (validNow.getDay() + 6) % 7; // 0=Mon ... 6=Sun
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

    const globalTarget = Number(context.targetPercentage ?? 75);
    const totalAttended = Number(context.totalAttended ?? 0);
    const totalClasses = Number(context.totalClasses ?? 0);
    const overallPct =
      context.overallPercentage !== undefined
        ? Number(context.overallPercentage)
        : totalClasses > 0
        ? (totalAttended / totalClasses) * 100
        : 100;

    const pGlobal = globalTarget / 100;
    const overallSafeBunks =
      totalClasses > 0 && pGlobal > 0
        ? Math.max(0, Math.floor((totalAttended - pGlobal * totalClasses) / pGlobal))
        : 0;
    const overallNeeded =
      totalClasses > 0 && pGlobal < 1
        ? Math.max(0, Math.ceil((pGlobal * totalClasses - totalAttended) / (1 - pGlobal)))
        : 0;

    const subjectsDigest = (context.subjects || []).map((s: any) => {
      const att = Number(s.attended || 0);
      const tot = Number(s.total || 0);
      const tgt = Number(s.target ?? globalTarget);
      const pct = s.percentage !== undefined ? Number(s.percentage) : tot > 0 ? (att / tot) * 100 : 100;
      const p = tgt / 100;
      const safeBunksLeft = tot > 0 && p > 0 ? Math.max(0, Math.floor((att - p * tot) / p)) : 0;
      const classesNeededForTarget = tot > 0 && p < 1 ? Math.max(0, Math.ceil((p * tot - att) / (1 - p))) : 0;
      return {

        id: s.id,
        name: s.name,
        code: s.code || "",
        attended: att,
        total: tot,
        pct,
        target: tgt,
        safeBunksLeft,
        classesNeededForTarget,
        remainingClasses: Number(s.remainingClasses || 0),
      };
    });

    const subjectNameById: Record<string, string> = {};
    for (const s of subjectsDigest) {
      subjectNameById[s.id] = s.name;
    }

    const weekdaySubjectMatrix: Record<number, string[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    const slots = Array.isArray(context.timetable_slots) ? context.timetable_slots : [];
    for (const slot of slots) {
      const dIdx = Number(slot.dayOfWeek);
      if (dIdx >= 0 && dIdx <= 6 && slot.subjectId) {
        weekdaySubjectMatrix[dIdx].push(slot.subjectId);
      }
    }

    const todayClasses = slots
      .filter((slot: any) => Number(slot.dayOfWeek) === todayDayIndex)
      .sort((a: any, b: any) => String(a.startTime || "").localeCompare(String(b.startTime || "")))
      .map((slot: any) => ({
        startTime: slot.startTime || "09:00",
        endTime: slot.endTime || "09:50",
        subjectId: slot.subjectId,
        subjectName: slot.subject?.name || subjectNameById[slot.subjectId] || "Scheduled Class",
        room: slot.room || "TBD",
        slotType: slot.type || slot.slotType || "Lecture",
      }));

    const currentHHMM = `${pad(validNow.getHours())}:${pad(validNow.getMinutes())}`;
    let nextUpcomingClass: { subjectName: string; dayName: string; startTime: string; endTime: string; room: string } | null = null;

    const remainingToday = todayClasses.filter((c) => c.startTime >= currentHHMM);
    if (remainingToday.length > 0) {
      const next = remainingToday[0];
      nextUpcomingClass = {
        subjectName: next.subjectName,
        dayName: "Today",
        startTime: next.startTime,
        endTime: next.endTime,
        room: next.room,
      };
    } else {
      for (let offset = 1; offset <= 7; offset++) {
        const checkDay = (todayDayIndex + offset) % 7;
        const daySlots = slots
          .filter((slot: any) => Number(slot.dayOfWeek) === checkDay)
          .sort((a: any, b: any) => String(a.startTime || "").localeCompare(String(b.startTime || "")));
        if (daySlots.length > 0) {
          const first = daySlots[0];
          nextUpcomingClass = {
            subjectName: first.subject?.name || subjectNameById[first.subjectId] || "Scheduled Class",
            dayName: offset === 1 ? `Tomorrow (${dayNames[checkDay]})` : dayNames[checkDay],
            startTime: first.startTime || "09:00",
            endTime: first.endTime || "09:50",
            room: first.room || "TBD",
          };
          break;
        }
      }
    }

    const todayMidnight = new Date(validNow.getFullYear(), validNow.getMonth(), validNow.getDate()).getTime();
    const allCalendarEvents = (Array.isArray(context.calendarEvents) ? context.calendarEvents : [])
      .map((e: any) => {
        const rawStart = e.date || e.startDate;
        const rawEnd = e.endDate || rawStart;
        const dStr = rawStart ? String(rawStart).split("T")[0] : "";
        const endStr = rawEnd ? String(rawEnd).split("T")[0] : dStr;
        const startObj = dStr ? new Date(`${dStr}T00:00:00`) : new Date(NaN);
        const endObj = endStr ? new Date(`${endStr}T23:59:59`) : startObj;
        const daysUntil = !isNaN(startObj.getTime())
          ? Math.max(0, Math.round((startObj.getTime() - todayMidnight) / (1000 * 60 * 60 * 24)))
          : 999;
        const daysAgo = !isNaN(endObj.getTime())
          ? Math.max(0, Math.round((todayMidnight - endObj.getTime()) / (1000 * 60 * 60 * 24)))
          : 0;
        return {
          title: e.title || e.name || e.eventName || "Academic Event",
          date: dStr,
          endDate: endStr !== dStr ? endStr : undefined,
          daysUntil,
          daysAgo,
          isPast: !isNaN(endObj.getTime()) && endObj.getTime() < todayMidnight,
          endMs: !isNaN(endObj.getTime()) ? endObj.getTime() : 0,
          eventType: String(e.eventType || e.event_type || "other").toLowerCase(),
        };
      })
      .filter((e) => Boolean(e.date));

    const nextUpcomingEvents = allCalendarEvents
      .filter((e) => !e.isPast)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      todayIso,
      todayDayName: dayNames[todayDayIndex],
      userName: context.userName || "Student",
      userEmail: context.userEmail || "",
      overall: {
        attended: totalAttended,
        total: totalClasses,
        percentage: overallPct,
        target: globalTarget,
        safeBunksLeft: overallSafeBunks,
        classesNeededForTarget: overallNeeded,
        status: overallPct >= globalTarget ? "Safe" : overallPct >= globalTarget - 5 ? "Warning" : "Danger",
      },
      subjects: subjectsDigest,
      todayClasses,
      nextUpcomingClass,
      allCalendarEvents,
      nextUpcomingEvents,
      weekdaySubjectMatrix,
    };
  }

  /**
   * Fast batch attendance report builder + background email dispatcher (< 80ms)
   * Eliminates the 30-day sequential getTodayAgenda DB loop!
   */
  public static async dispatchFastReport(
    reportType: string,
    reportTitle: string,
    context: CopilotContext,
    customStartDate?: string,
    customEndDate?: string
  ): Promise<{ reply: string; action: ActionPayload }> {
    let userEmail = context.userEmail || "";
    let userName = context.userName || "Student";
    let classesAttended = 0;
    let classesMissed = 0;
    let classesOff = 0;
    let totalClasses = 0;
    const dailySummaries: { date: string; summary: string; remarks?: string[]; events?: string[]; eventObjects?: any[] }[] = [];

    const endDate = customEndDate ? new Date(customEndDate) : new Date();
    const startDate = customStartDate ? new Date(customStartDate) : new Date();
    if (!customStartDate) {
      if (reportType === "monthly") startDate.setDate(startDate.getDate() - 30);
      else if (reportType === "semester" && context.startDate) startDate.setTime(new Date(context.startDate).getTime());
      else if (reportType === "custom") startDate.setDate(startDate.getDate() - 30);
      else startDate.setDate(startDate.getDate() - 7);
    }

    const formattedStartDate = startDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const formattedEndDate = endDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

    if (context.userId) {
      try {
        const [user, recentLogs] = await Promise.all([
          !userEmail
            ? prisma.user.findUnique({ where: { id: context.userId }, select: { email: true, name: true } })
            : Promise.resolve({ email: userEmail, name: userName }),
          prisma.attendance.findMany({
            where: {
              userId: context.userId,
              date: { gte: startDate, lte: endDate },
              ...(context.activeSemesterId ? { subject: { semesterId: context.activeSemesterId } } : {}),
            },
            include: { subject: { select: { name: true } } },
            orderBy: { date: "asc" },
          }),
        ]);

        if (user) {
          userEmail = user.email || userEmail;
          userName = user.name || userName;
        }

        classesAttended = recentLogs.filter((l) => ["present", "medical", "od"].includes(l.status)).length;
        classesMissed = recentLogs.filter((l) => l.status === "absent").length;
        classesOff = recentLogs.filter((l) => ["off", "cancelled"].includes(l.status)).length;
        totalClasses = classesAttended + classesMissed;

        // Group logs by YYYY-MM-DD in O(N) memory instead of 30 sequential DB calls
        const logsByDate = new Map<string, any[]>();
        for (const log of recentLogs) {
          const dIso = log.date instanceof Date ? log.date.toISOString().split("T")[0] : String(log.date).split("T")[0];
          const list = logsByDate.get(dIso) || [];
          list.push(log);
          logsByDate.set(dIso, list);
        }

        const currDate = new Date(startDate);
        currDate.setHours(0, 0, 0, 0);
        const endObj = new Date(endDate);
        endObj.setHours(23, 59, 59, 999);
        const pad = (n: number) => String(n).padStart(2, "0");

        while (currDate <= endObj) {
          const dateIso = `${currDate.getFullYear()}-${pad(currDate.getMonth() + 1)}-${pad(currDate.getDate())}`;
          const dayLogs = logsByDate.get(dateIso) || [];
          const activeEvents = (context.calendarEvents || []).filter((e: any) => {
            const rawStart = e.startDate || e.date;
            if (!rawStart) return false;
            const eStart = new Date(rawStart);
            if (isNaN(eStart.getTime())) return false;
            eStart.setHours(0, 0, 0, 0);
            const eEnd = e.endDate ? new Date(e.endDate) : new Date(eStart);
            eEnd.setHours(23, 59, 59, 999);
            return currDate >= eStart && currDate <= eEnd;
          });

          if (dayLogs.length > 0 || activeEvents.length > 0) {
            let present = 0;
            let absent = 0;
            let off = 0;
            const remarksSet = new Set<string>();
            const eventsSet = new Set<string>();
            const eventObjects: { title: string; eventType: string }[] = [];
            const absentSubjects: string[] = [];

            for (const item of dayLogs) {
              const s = item.status;
              if (["present", "medical", "od"].includes(s)) present++;
              else if (s === "absent") {
                absent++;
                if (item.subject?.name) absentSubjects.push(item.subject.name);
              } else if (["off", "cancelled"].includes(s)) off++;

              if (item.remarks && item.remarks.trim() && item.remarks !== "Previous Timetable / Extra Class") {
                remarksSet.add(item.remarks.trim());
              }
            }

            for (const e of activeEvents) {
              const title = e.title || e.name || "Event";
              eventsSet.add(title);
              eventObjects.push({ title, eventType: e.eventType || e.event_type || "other" });
            }

            const parts: string[] = [];
            if (present > 0) parts.push(`${present} present`);
            if (absent > 0) parts.push(`${absent} absent${absentSubjects.length > 0 ? ` (${absentSubjects.join(", ")})` : ""}`);
            if (off > 0) parts.push(`${off} off`);

            const summary = parts.length > 0 ? parts.join(", ") : eventObjects.length > 0 ? "No classes" : "No activity";
            const dateStr = currDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
            dailySummaries.push({
              date: dateStr,
              summary,
              remarks: Array.from(remarksSet),
              events: Array.from(eventsSet),
              eventObjects,
            });
          }
          currDate.setDate(currDate.getDate() + 1);
        }
      } catch (dbErr) {
        console.error("[CustomMlCopilotService] Fast report batch query failed:", dbErr);
      }
    }

    const stats = {
      overallPercentage: context.overallPercentage ?? 100,
      attended: classesAttended,
      missed: classesMissed,
      off: classesOff,
      total: totalClasses,
      dailySummaries,
      dateRange: `${formattedStartDate} - ${formattedEndDate}`,
      subjects: context.subjects || [],
    };

    let reply = "";
    if (!userEmail) {
      reply = `I've prepared your ${reportType} attendance summary (${formattedStartDate} – ${formattedEndDate}), but no email address is linked to your profile. Please add your email in Settings > Edit Profile!`;
    } else {
      reply = `Generating and emailing your ${reportType} attendance report (${formattedStartDate} – ${formattedEndDate}) to ${userEmail} right now! Check your inbox in a few moments.`;
      // Non-blocking background email dispatch so the user gets an instant (< 80ms) response
      Promise.resolve()
        .then(async () => {
          if (reportType === "monthly") {
            return await EmailService.sendMonthlyReport(userEmail, userName, stats);
          } else if (reportType === "weekly") {
            return await EmailService.sendWeeklyReport(userEmail, userName, stats);
          } else {
            return await EmailService.sendCustomReport(userEmail, userName, stats, reportTitle);
          }
        })
        .then((mailRes) => {
          console.info(`[AIChat:FastReport] Background email dispatch to "${userEmail}":`, {
            success: mailRes?.success,
            id: mailRes?.data?.id,
          });
        })
        .catch((err) => {
          console.error(`[AIChat:FastReport] Background email error for "${userEmail}":`, err?.message || err);
        });
    }

    const action = this.createAction(
      "TRIGGER_REPORT",
      { email: userEmail, stats, type: reportType },
      userEmail ? `email:${userEmail}` : "user:report",
      `Send ${reportType} attendance report to ${userEmail || "registered email"}`,
      `Safe action: Dispatches ${reportType} attendance report email.`
    );

    return {
 reply, action };
  }

  /**
   * Normalize speech-to-text splits and common acoustic variations
   */
  private static stripOuterPunctuation(str: string): string {
    let prev = str;
    const re = /^[\s"'“”‘’`.,;:!?~_/\\()[\]{}\-]+|[\s"'“”‘’`.,;:!?~_/\\()[\]{}\-]+$/g;
    for (let i = 0; i < 4; i++) {
      const next = prev.replace(re, "").trim();
      if (next === prev) break;
      prev = next;
    }
    return prev;
  }

  public static boundedEditDistance(a: string, b: string, maxDist = 2): number {
    const m = a.length;
    const n = b.length;
    if (Math.abs(m - n) > maxDist) return maxDist + 1;
    if (a === b) return 0;

    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[m][n];
  }

  private static readonly EXPLICIT_DOMAIN_TYPOS: Record<string, string> = {
    tody: "today",
    tdy: "today",
    todays: "today's",
    tmr: "tomorrow",
    tmrw: "tomorrow",
    tomorow: "tomorrow",
    tommorow: "tomorrow",
    tomarrow: "tomorrow",
    tmorow: "tomorrow",
    tomorrows: "tomorrow's",
    tomorows: "tomorrow's",
    yday: "yesterday",
    yestrday: "yesterday",
    yestarday: "yesterday",
    yesterdy: "yesterday",
    monady: "monday",
    mnday: "monday",
    tuesdy: "tuesday",
    teusday: "tuesday",
    wednsday: "wednesday",
    wednesdy: "wednesday",
    wensday: "wednesday",
    thrusday: "thursday",
    thursdy: "thursday",
    thrsday: "thursday",
    friady: "friday",
    fridya: "friday",
    fiday: "friday",
    saturdy: "saturday",
    satrday: "saturday",
    sundya: "sunday",
    sundy: "sunday",
    weeek: "week",
    wekk: "week",
    wekly: "weekly",
    wekley: "weekly",
    wkly: "weekly",
    mnth: "month",
    monts: "months",
    mntly: "monthly",
    monhtly: "monthly",
    mnthly: "monthly",
    atendance: "attendance",
    attandance: "attendance",
    attendence: "attendance",
    attendnce: "attendance",
    atendence: "attendance",
    attendane: "attendance",
    timetabel: "timetable",
    timtable: "timetable",
    timetble: "timetable",
    timetabl: "timetable",
    tabel: "table",
    calender: "calendar",
    calandar: "calendar",
    calndr: "calendar",
    shedule: "schedule",
    schdule: "schedule",
    scedule: "schedule",
    schedual: "schedule",
    scheduel: "schedule",
    routin: "routine",
    routiene: "routine",
    assignemnt: "assignment",
    assignmnt: "assignment",
    asignment: "assignment",
    assingment: "assignment",
    assignemnts: "assignments",
    assignmnts: "assignments",
    asignments: "assignments",
    assingments: "assignments",
    homewrk: "homework",
    homwork: "homework",
    pendng: "pending",
    pnding: "pending",
    birhtday: "birthday",
    birtday: "birthday",
    birthdy: "birthday",
    brithday: "birthday",
    birthay: "birthday",
    birhtdays: "birthdays",
    birtdays: "birthdays",
    birthdys: "birthdays",
    brithdays: "birthdays",
    bday: "birthday",
    bdays: "birthdays",
    holidy: "holiday",
    holidya: "holiday",
    holydays: "holidays",
    holidys: "holidays",
    holdays: "holidays",
    holydy: "holiday",
    festivel: "festival",
    festvals: "festivals",
    festivels: "festivals",
    seting: "settings",
    setings: "settings",
    settnigs: "settings",
    setttings: "settings",
    notifcation: "notification",
    notificaton: "notification",
    notifcations: "notifications",
    notificatons: "notifications",
    remider: "reminder",
    remidner: "reminder",
    remidners: "reminders",
    remiders: "reminders",
    sumary: "summary",
    summery: "summary",
    sumarry: "summary",
    summry: "summary",
    histroy: "history",
    histry: "history",
    ordnance: "ordinance",
    ordinence: "ordinance",
    ordinace: "ordinance",
    condonaton: "condonation",
    condanation: "condonation",
    reprot: "report",
    repot: "report",
    repots: "reports",
    reprots: "reports",
    rport: "report",
    subjet: "subject",
    subjets: "subjects",
    subjct: "subject",
    subjcts: "subjects",
    suject: "subject",
    sujects: "subjects",
    clasroom: "classroom",
    clasrooms: "classrooms",
    classrom: "classroom",
    classroms: "classrooms",
    clases: "classes",
    classs: "classes",
    lectur: "lecture",
    lecturs: "lectures",
    practcal: "practical",
    practcals: "practicals",
    semster: "semester",
    semestr: "semester",
    semstr: "semester",
    smester: "semester",
    coundown: "countdown",
    coutdown: "countdown",
    countdwn: "countdown",
    coundowns: "countdowns",
    coutdowns: "countdowns",
    exm: "exam",
    exms: "exams",
    exma: "exam",
    exmas: "exams",
    midseam: "midsem",
    midesm: "midsem",
    endseam: "endsem",
    endesm: "endsem",
    predicitive: "predictive",
    predective: "predictive",
    forcst: "forecast",
    forcast: "forecast",
    simualte: "simulate",
    simulat: "simulate",
    simualt: "simulate",
    simualtion: "simulation",
    simlation: "simulation",
    hapens: "happens",
    bnk: "bunk",
    skp: "skip",
    percentge: "percentage",
    percntage: "percentage",
    precentage: "percentage",
    frequncy: "frequency",
    freuqency: "frequency",
    profil: "profile",
    proifle: "profile",
    devics: "devices",
    devies: "devices",
    deivces: "devices",
    feedbck: "feedback",
    feddback: "feedback",
    feeback: "feedback",
    isue: "issue",
    issu: "issue",
    glith: "glitch",
    gltch: "glitch",
    complnt: "complaint",
    complant: "complaint",
    absnt: "absent",
    abscent: "absent",
    abset: "absent",
    presnt: "present",
    prsent: "present",
    preesnt: "present",
    medicall: "medical",
    medicl: "medical",
    attnded: "attended",
    atended: "attended",
    missd: "missed",
    mised: "missed",
    bunkng: "bunking",
    bnking: "bunking",
    skpping: "skipping",
    skiping: "skipping",
    becuase: "because",
    becasue: "because",
    becuse: "because",
    reasn: "reason",
    rmark: "remark",
    rmk: "remark",
    upcomng: "upcoming",
    upcomming: "upcoming",
    upcmoing: "upcoming",
    evnt: "event",
    evnts: "events",
    evetns: "events",
    oepn: "open",
    opne: "open",
    openn: "open",
    opn: "open",
    shwo: "show",
    chcek: "check",
    chekc: "check",
    swtich: "switch",
    swithc: "switch",
    toggel: "toggle",
    toggl: "toggle",
    mdoe: "mode",
    thme: "theme",
    canceld: "canceled",
    cancled: "canceled",
    cancelld: "cancelled",
    delte: "delete",
    delet: "delete",
    dlete: "delete",
    complte: "complete",
    compelte: "complete",
    cmplete: "complete",
    updt: "update",
    updat: "update",
    chang: "change",
    chng: "change",
    enble: "enable",
    enabl: "enable",
    disble: "disable",
    disabl: "disable",
    anlytics: "analytics",
    analyics: "analytics",
    changlog: "changelog",
    changelg: "changelog",
    prefrences: "preferences",
    prefernces: "preferences",
  };

  private static readonly DOMAIN_CANONICAL_VOCAB = [
    "attendance",
    "timetable",
    "calendar",
    "schedule",
    "routine",
    "assignment",
    "assignments",
    "homework",
    "birthday",
    "birthdays",
    "holiday",
    "holidays",
    "festival",
    "festivals",
    "vacation",
    "settings",
    "preferences",
    "notification",
    "notifications",
    "reminder",
    "reminders",
    "frequency",
    "summary",
    "history",
    "ordinance",
    "condonation",
    "report",
    "reports",
    "analytics",
    "subject",
    "subjects",
    "classroom",
    "classrooms",
    "classes",
    "lecture",
    "lectures",
    "practical",
    "practicals",
    "semester",
    "countdown",
    "countdowns",
    "midsem",
    "endsem",
    "predictive",
    "forecast",
    "simulate",
    "simulation",
    "percentage",
    "profile",
    "devices",
    "sessions",
    "feedback",
    "complaint",
    "changelog",
    "absent",
    "present",
    "medical",
    "attended",
    "missed",
    "bunking",
    "skipping",
    "cancelled",
    "canceled",
    "tomorrow",
    "yesterday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "upcoming",
    "pending",
    "weekly",
    "monthly",
    "events",
    "switch",
    "toggle",
    "delete",
    "complete",
    "completed",
    "update",
    "enable",
    "disable",
    "because",
    "reason",
    "remark",
  ];

  private static readonly DOMAIN_CANONICAL_SET = new Set(CustomMlCopilotService.DOMAIN_CANONICAL_VOCAB);

  private static readonly PROTECTED_ENGLISH_WORDS = new Set([
    "prevent",
    "parents",
    "parent",
    "preset",
    "percent",
    "patience",
    "patient",
    "teacher",
    "weather",
    "already",
    "earlier",
    "friends",
    "friend",
    "student",
    "students",
    "project",
    "projects",
    "object",
    "suspect",
    "subtext",
    "protect",
    "reject",
    "glasses",
    "clauses",
    "crashes",
    "victory",
    "mystery",
    "sittings",
    "getting",
    "medieval",
    "magical",
    "median",
    "attendants",
    "stimulation",
    "similar",
    "remainder",
    "vocation",
    "compliant",
    "advices",
    "devises",
    "banking",
    "dunking",
    "bunker",
    "support",
    "export",
    "import",
    "depart",
    "resort",
    "problem",
    "problems",
    "morning",
    "evening",
    "tonight",
    "weekend",
    "working",
    "nothing",
    "another",
    "through",
    "without",
    "missing",
    "looking",
    "feeling",
    "sitting",
    "running",
    "brother",
    "planned",
    "calling",
    "happens",
    "current",
    "default",
    "deleted",
    "started",
    "stopped",
    "writing",
    "written",
    "someone",
    "anybody",
    "anyone",
    "everybody",
    "everyone",
    "between",
    "against",
    "account",
    "college",
    "welcome",
    "offline",
    "android",
    "desktop",
    "windows",
    "version",
    "location",
    "operating",
    "systems",
    "database",
    "management",
    "computer",
    "networks",
    "mathematics",
    "algorithms",
    "machine",
    "learning",
    "artificial",
    "intelligence",
    "software",
    "engineering",
    "communication",
    "physics",
    "chemistry",
    "theory",
    "computation",
    "architecture",
    "organization",
    "science",
  ]);

  private static readonly ENTITY_FUZZY_STOP_WORDS = new Set([
    "mark",
    "record",
    "log",
    "set",
    "my",
    "me",
    "attendance",
    "present",
    "absent",
    "medical",
    "duty",
    "off",
    "leave",
    "today",
    "tomorrow",
    "yesterday",
    "class",
    "classes",
    "lecture",
    "lectures",
    "session",
    "sessions",
    "slot",
    "slots",
    "lab",
    "labs",
    "practical",
    "practicals",
    "demo",
    "what",
    "happens",
    "miss",
    "skip",
    "bunk",
    "attend",
    "attending",
    "check",
    "show",
    "tell",
    "current",
    "overall",
    "total",
    "status",
    "percentage",
    "summary",
    "safe",
    "need",
    "needed",
    "many",
    "until",
    "reach",
    "target",
    "next",
    "week",
    "days",
    "from",
    "with",
    "because",
    "reason",
    "remark",
    "note",
    "comment",
    "shift",
    "move",
    "reschedule",
    "postpone",
    "change",
    "please",
    "about",
    "your",
    "when",
    "whose",
    "birthday",
    "birthdays",
  ]);

  private static normalizeDomainToken(word: string): string {
    const low = word.toLowerCase();
    const explicit = this.EXPLICIT_DOMAIN_TYPOS[low];
    if (explicit) {
      return /^[A-Z]/.test(word) ? explicit.charAt(0).toUpperCase() + explicit.slice(1) : explicit;
    }
    if (low.length < 6 || this.DOMAIN_CANONICAL_SET.has(low) || this.PROTECTED_ENGLISH_WORDS.has(low)) {
      return word;
    }

    const maxDist = low.length >= 8 ? 2 : 1;
    let bestWord: string | null = null;
    let bestDist = maxDist + 1;
    let tied = false;

    for (const cand of this.DOMAIN_CANONICAL_VOCAB) {
      if (Math.abs(cand.length - low.length) > maxDist) continue;
      const dist = this.boundedEditDistance(low, cand, maxDist);
      if (dist > maxDist) continue;
      if ((dist === 2 || low.length === 6) && low[0] !== cand[0]) continue;
      if (dist < bestDist) {
        bestDist = dist;
        bestWord = cand;
        tied = false;
      } else if (dist === bestDist && bestWord !== cand) {
        tied = true;
      }
    }

    if (!bestWord || tied) return word;
    return /^[A-Z]/.test(word) ? bestWord.charAt(0).toUpperCase() + bestWord.slice(1) : bestWord;
  }

  public static normalizeVoiceQuery(raw: string): string {
    if (!raw) return "";

    const spans: string[] = [];
    const mask = (s: string) => {
      const idx = spans.length;
      spans.push(s);
      return `__ATTXSPAN${idx}__`;
    };

    let masked = raw
      .replace(/"[^"\n]*"/g, (m) => mask(m))
      .replace(/(?:^|(?<=\s))'[^'\n]{2,}'(?=$|[\s.,!?;:])/g, (m) => mask(m))
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (m) => mask(m))
      .replace(/https?:\/\/\S+|(?:^|(?<=\s))\/[A-Za-z0-9._/-]+/g, (m) => mask(m))
      .replace(/(\b(?:feedback|complaint|issue|bug|problem|report)\s*[:=]\s*)(.+)$/i, (_m, p1, p2) => `${p1}${mask(p2)}`);

    if (
      /^\s*(?:please\s+)?(?:mark|record|log|set)\b/i.test(masked) &&
      !/\b(?:assignment|assignemnt|assignmnt|task|homework|homewrk)\b/i.test(masked)
    ) {
      masked = masked.replace(
        /(\b(?:with\s+(?:a\s+)?)?(?:remarks?|rmarks?|rmks?|reasons?|reasns?|notes?|comments?|bec(?:au|ua|a|u)?se(?:\s+of)?|due\s+to)\s*[:=\s]\s*)(.+)$/i,
        (_m, p1, p2) => (/^__ATTXSPAN\d+__$/.test(p2.trim()) ? `${p1}${p2}` : `${p1}${mask(p2)}`)
      );
    }

    const tokenNormalized = masked.replace(/\b[A-Za-z]{3,}\b/g, (word) => {
      if (word.startsWith("__ATTXSPAN")) return word;
      return this.normalizeDomainToken(word);
    });

    const sttJoined = tokenNormalized
      .replace(/\btime\s+table\b/gi, "timetable")
      .replace(/\bpeer\s*[- ]?sync\b/gi, "peer-sync")
      .replace(/\bclass\s+room(s)?\b/gi, "classroom$1")
      .replace(/\bmid\s+sem(ester)?\b/gi, "midsem")
      .replace(/\bend\s+sem(ester)?\b/gi, "endsem")
      .replace(/\battend\s+x\b/gi, "attendx")
      .replace(/\bdark\s+theme\b/gi, "dark mode")
      .replace(/\blight\s+theme\b/gi, "light mode")
      .replace(/\bsystem\s+theme\b/gi, "system mode")
      .replace(/\bheads?\s+up\b/gi, "heads-up");

    let restored = sttJoined;
    for (let pass = 0; pass < 3 && /__ATTXSPAN\d+__/.test(restored); pass++) {
      restored = restored.replace(/__ATTXSPAN(\d+)__/g, (_m, idx) => spans[Number(idx)] ?? "");
    }
    return restored;
  }

  /**
   * Tier 1 & Tier 2 Fast-Path Router (< 15ms deterministic local execution, 0 Gemini tokens)
   * Returns null if the query requires Tier 3 (Gemini 3.7/3.8 Flash).
   */
  public static async tryFastPath(
    query: string,
    context: CopilotContext,
    generalCtx: ReturnType<typeof CustomMlCopilotService.buildGeneralContext>
  ): Promise<CopilotResponse | null> {
    const rawClean = this.stripOuterPunctuation(query)
      .replace(/^(?:(?:hey|hi|hello|ok|okay)?\s*(?:attendx|assistant|bot|ai)[\s,:]+)/i, "");
    const normalized = this.normalizeVoiceQuery(rawClean);
    const lower = this.stripOuterPunctuation(normalized).toLowerCase();
    const localDate = context.localTime ? new Date(context.localTime) : new Date();

    // 1. GREETINGS, FAREWELLS & SMALL TALK (Deterministic Fast-Path <1ms)
    const { userName, overall, nextUpcomingClass } = generalCtx;

    // 1a. Farewells ("see you later", "bye", "goodbye", "cya")
    const farewellPattern =
      /^(?:bye(?:\s+bye)?|byebye|goodbye|good\s+bye|cya(?:\s+later)?|see\s+(?:you|ya|u)(?:\s+(?:later|soon|around))?|catch\s+you\s+later|talk\s+to\s+you\s+later|take\s+care|have\s+a\s+(?:good|great|nice)\s+day|goodnight|good\s+night)$/i;
    if (farewellPattern.test(lower)) {
      const reply = /\bsee\s+(?:you|ya|u)\s+later\b/i.test(lower)
        ? `Goodbye, ${userName.split(" ")[0] || userName}! Feel free to reach back out anytime you need help with your timetable or attendance. Have a great day!`
        : `See you later, ${userName}! Stay on top of your ${overall.target}% attendance goal!`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 1b. Gratitude ("thanks", "thank you", "thanks a lot", "tysm")
    const gratitudePattern =
      /^(?:thank(?:s(?:\s+(?:a\s+lot|so\s+much|very\s+much))?|\s+you(?:\s+(?:so\s+much|very\s+much|a\s+lot))?|\s+u)?|thx|ty|tysm|appreciate\s+it)[\s.?!]*$/i;
    if (gratitudePattern.test(lower)) {
      const reply = `You're welcome, ${userName}! Let me know anytime you need help with your attendance or schedule.`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 1c. Assistant Identity & Creator ("who made you", "who are you")
    const identityPattern =
      /^(?:who\s+(?:are|r)\s+(?:you|u)|what\s+(?:is|'s)\s+your\s+name|who\s+(?:made|created|built|developed|designed)\s+(?:you|u)|tell\s+me\s+about\s+yourself|what\s+are\s+you)[\s.?!]*$/i;
    if (identityPattern.test(lower)) {
      const reply = `I am AttendX AI Copilot, created and engineered by **Naman Rai** as your intelligent academic companion and policy advisor for IIIT Una.`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 1d. System Capabilities ("what can you do", "help")
    const capabilityPattern =
      /^(?:what\s+can\s+you\s+do|what\s+do\s+you\s+do|help|features)[\s.?!]*$/i;
    if (capabilityPattern.test(lower)) {
      const reply = `I can instantly check your attendance & safe bunks, simulate leaves, switch light/dark themes, navigate across the app, tell you your next class or upcoming holiday, swap timetable slots, and email your weekly or monthly attendance reports!`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 1e. Small-Talk ("how are you", "what's up")
    const smallTalkPattern =
      /^(?:how\s+(?:are|r)\s+(?:you|u|ya)(?:\s+doing)?|how(?:'s|\s+is)\s+it\s+going|what(?:'s|\s+is)\s+up|whats\s+up|sup|wassup)[\s.?!]*$/i;
    if (smallTalkPattern.test(lower)) {
      let reply = `Hey ${userName}! Your overall attendance is **${overall.percentage.toFixed(1)}%** (${overall.attended}/${overall.total} classes — **${overall.status}** vs your ${overall.target}% target).`;
      if (nextUpcomingClass) {
        reply += ` Your next class is **${nextUpcomingClass.subjectName}** (${nextUpcomingClass.dayName} at ${nextUpcomingClass.startTime}).`;
      }
      reply += ` How can I help you today?`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 1f. Greetings ("hi", "hello", "good morning")
    const greetingPattern =
      /^(?:\s*(?:hi+|he+y+|hello+|hey|heya|howdy|sup|yo|namaste|greetings|good\s+(?:morning|afternoon|evening|day))\s*){1,3}[\s.?!]*$/i;
    if (greetingPattern.test(lower)) {
      let reply = `Hey ${userName}! Your overall attendance is **${overall.percentage.toFixed(1)}%** (${overall.attended}/${overall.total} classes — **${overall.status}** vs your ${overall.target}% target).`;
      if (nextUpcomingClass) {
        reply += ` Your next class is **${nextUpcomingClass.subjectName}** (${nextUpcomingClass.dayName} at ${nextUpcomingClass.startTime}).`;
      }
      reply += ` How can I help you today?`;
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }
    // 2. THEME SWITCHING (Light / Dark / System Mode)
    const themeMatch = lower.match(
      /^(?:please\s+)?(?:switch|change|set|turn|enable|toggle|go|use)?\s*(?:to\s+|on\s+)?(dark|light|system)\s*(?:mode|theme)?$/i
    ) || lower.match(/\b(?:switch|change|set|turn)\s+(?:the\s+)?(?:app\s+)?(?:theme|mode)\s+to\s+(dark|light|system)\b/i);
    if (themeMatch) {
      const theme = themeMatch[1].toLowerCase() as "dark" | "light" | "system";
      const action = this.createAction(
        "SWITCH_THEME",
        { theme },
        "theme:ui",
        `Switch app theme to ${theme} mode`,
        "Safe action: Updates visual theme immediately."
      );
      const reply = `Switched your app appearance to **${theme} mode**.`;
      return {

        intent: "UPDATE_SETTINGS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 2.5 TIMETABLE SCHEDULE QUERIES BEFORE NAVIGATION ("Today's schedule", "Timetable today", "Tomorrow's routine", "Labs today")
    const isScheduleQuery =
      /^(?:what(?:'s|\s+is)\s+(?:my\s+)?)?(?:next\s+(?:class|lecture|lab)|classes\s+today|(?:my\s+)?(?:classes|schedule|timetable|routine)\s+today|today(?:'s)?\s+(?:classes|schedule|timetable)|timetable\s+today)$/i.test(
        lower
      ) ||
      /^what\s+classes\s+(?:do\s+i\s+have|are\s+there)\s+(?:today|tomorrow)\??$/i.test(lower) ||
      /\b(?:routine|schedule|timetable|classes)\s+(?:for\s+|on\s+)?tomorrow\b/i.test(lower) ||
      /\btomorrow(?:'s)?\s+(?:routine|schedule|timetable|classes)\b/i.test(lower) ||
      /\b(?:do\s+i\s+have\s+any|any|are\s+there\s+any|show(?:\s+me)?)\s+labs?\s+(?:today|tomorrow)\b/i.test(lower) ||
      /^(?:labs?|practicals?)\s+(?:today|tomorrow)\b/i.test(lower);

    if (isScheduleQuery) {
      const { todayClasses, nextUpcomingClass: nextCls, todayDayName } = generalCtx;
      if (/next\s+(?:class|lecture|lab)/i.test(lower)) {
        const reply = nextCls
          ? `Your next class is **${nextCls.subjectName}** (${nextCls.dayName}, **${nextCls.startTime} – ${nextCls.endTime}**${nextCls.room && nextCls.room !== "TBD" ? `, Room ${nextCls.room}` : ""}).`
          : `You have no upcoming classes found in your weekly timetable.`;
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      const asksTomorrow = /\btomorrow\b/i.test(lower);
      const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const baseNow = this.toWallClock(context.localTime);
      const todayDayIdx = (baseNow.getUTCDay() + 6) % 7;
      const targetDayIdx = asksTomorrow ? (todayDayIdx + 1) % 7 : todayDayIdx;
      const targetDayLabel = asksTomorrow ? `tomorrow (${dayNames[targetDayIdx]})` : `today (${todayDayName})`;

      const subjectNameMap: Record<string, string> = {};
      for (const s of context.subjects || []) subjectNameMap[s.id] = s.name;
      const slotsArr = Array.isArray(context.timetable_slots) ? context.timetable_slots : [];
      const dayClasses = asksTomorrow
        ? slotsArr
            .filter((slot: any) => Number(slot.dayOfWeek) === targetDayIdx)
            .sort((a: any, b: any) => String(a.startTime || "").localeCompare(String(b.startTime || "")))
            .map((slot: any) => ({
              startTime: slot.startTime || "09:00",
              endTime: slot.endTime || "09:50",
              subjectName: slot.subject?.name || subjectNameMap[slot.subjectId] || "Scheduled Class",
              room: slot.room || "TBD",
              slotType: slot.type || slot.slotType || "Lecture",
            }))
        : todayClasses;

      if (/\b(?:labs?|practicals?)\b/i.test(lower)) {
        const labs = dayClasses.filter(
          (c: any) => /lab|practical/i.test(String(c.slotType || "")) || /\blab\b|practical/i.test(String(c.subjectName || ""))
        );
        const reply =
          labs.length === 0
            ? `You have **no labs scheduled ${targetDayLabel}**!`
            : `Yes! You have **${labs.length}** lab session${labs.length !== 1 ? "s" : ""} **${targetDayLabel}**:\n${labs
                .map((c: any) => `• **${c.startTime} – ${c.endTime}**: ${c.subjectName}${c.room && c.room !== "TBD" ? ` (${c.room})` : ""}`)
                .join("\n")}`;
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      const reply =
        dayClasses.length === 0
          ? `You have **no classes scheduled ${targetDayLabel}**!${!asksTomorrow && nextCls ? ` Your next class is **${nextCls.subjectName}** on ${nextCls.dayName} at ${nextCls.startTime}.` : ""}`
          : `Here is your schedule for **${targetDayLabel}** (${dayClasses.length} session${dayClasses.length !== 1 ? "s" : ""}):\n${dayClasses
              .map((c: any) => `• **${c.startTime} – ${c.endTime}**: ${c.subjectName} (${c.slotType}${c.room && c.room !== "TBD" ? `, ${c.room}` : ""})`)
              .join("\n")}`;
      return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
    }

    // 3. APP NAVIGATION (Direct Screen Jumps - Supports command verbs OR bare screen utterances)
    const strippedNav = this.stripOuterPunctuation(
      lower
        .replace(/^(?:can\s+you(?:\s+please)?|could\s+you(?:\s+please)?|would\s+you|please|pls|i\s+want\s+to|i\s+need\s+to|help\s+me(?:\s+to)?|let\s+me|just)\s+/i, "")
        .replace(/^(?:navigate(?:\s+to)?|open(?:\s+up)?|go\s+to|take\s+me\s+to|show(?:\s+me)?|view|switch\s+to|display|check(?:\s+out)?|bring\s+up|launch|see|head\s+to)\s+/i, "")
        .replace(/^(?:all\s+)?(?:the|my|our)\s+/i, "")
        .replace(/\s+(?:please|pls|for\s+me|now|right\s+now|asap|screen|tab|page|view|modal|section|form|dialog)$/i, "")
    );

    let navTarget: { path: string; title: string } | null = null;

    if (/^(?:(?:semester|mid[\s-]?semester|end[\s-]?sem|my)\s+)?(?:wrap|replay|wrapped|year\s+in\s+review)$/i.test(strippedNav)) {
      navTarget = { path: "/wrap", title: "Semester Replay / Wrap" };
    } else if (/^(?:(?:exam|semester|holiday|academic|event|upcoming)\s+)?countdowns?$|^countdown(?:\s+timers?)?$/i.test(strippedNav)) {
      navTarget = { path: "/semester/countdowns", title: "Semester Countdowns" };
    } else if (/^(?:(?:semester|academic|upcoming|college)\s+)?holidays?$|^holiday\s+list$/i.test(strippedNav) && !/^list\b/i.test(lower)) {
      navTarget = { path: "/semester/holidays", title: "Semester Holidays" };
    } else if (/^(?:(?:semester|academic|upcoming|calendar)\s+)?events?$|^academic\s+calendar$|^event\s+list$/i.test(strippedNav) && !/^list\b/i.test(lower)) {
      navTarget = { path: "/semester/events", title: "Semester Events" };
    } else if (/^(?:(?:class|weekly|daily)\s+)?(?:timetable|time\s*table|schedule|routine)$/i.test(strippedNav)) {
      navTarget = { path: "/timetable", title: "Timetable" };
    } else if (/^(?:edit\s+)?profile$|^my\s+account$|^user\s+profile$/i.test(strippedNav)) {
      navTarget = { path: "/settings/profile", title: "Edit Profile" };
    } else if (/^(?:(?:linked|active|connected|logged\s*in)\s+)?(?:devices|sessions)$/i.test(strippedNav)) {
      navTarget = { path: "/settings/devices", title: "Linked Devices" };
    } else if (/^peer\s*[- ]?sync$|^friends\s+sync$|^data\s+transfer$/i.test(strippedNav)) {
      navTarget = { path: "/settings/peer-sync", title: "Peer Sync" };
    } else if (/^(?:(?:send|give|open|show|submit)\s+)?feedback(?:\s+(?:form|page|screen|tab|dialog|modal))?$|^report\s+(?:a\s+)?(?:bug|issue)$/i.test(strippedNav)) {
      navTarget = { path: "/settings/feedback", title: "Send Feedback" };
    } else if (/^changelog$|^what'?s\s+new$|^update\s+history$|^release\s+notes$/i.test(strippedNav)) {
      navTarget = { path: "/settings/changelog", title: "Update History" };
    } else if (/^contact(?:\s+us)?$|^support$/i.test(strippedNav)) {
      navTarget = { path: "/settings/contact", title: "Contact Us" };
    } else if (/^faqs?$|^help(?:\s+(?:desk|center|&?\s*support))?$/i.test(strippedNav)) {
      navTarget = { path: "/settings/faq", title: "FAQ" };
    } else if (/^(?:app\s+)?(?:settings|preferences|options)$/i.test(strippedNav)) {
      navTarget = { path: "/settings", title: "Settings" };
    } else if (/^(?:(?:detailed|attendance|analytics)\s+)?reports?$|^analytics$|^bunk\s+calculator$|^attendance\s+stats?$/i.test(strippedNav)) {
      navTarget = { path: "/report", title: "Analytics Reports" };
    } else if (/^(?:attendance\s+)?(?:forecast|predictive|prediction)(?:\s+engine)?$|^what\s*if\s+calculator$/i.test(strippedNav)) {
      navTarget = { path: "/predictive", title: "Forecast Engine" };
    } else if (/^(?:my\s+)?(?:subjects?|courses?)$|^attendance\s+cards?$/i.test(strippedNav)) {
      navTarget = { path: "/subjects", title: "Subjects" };
    } else if (/^(?:(?:pending|upcoming|academic|my)\s+)?(?:assignments?|tasks?)$|^todo(?:\s*list)?$|^homework$/i.test(strippedNav)) {
      navTarget = { path: "/assignments", title: "Assignments" };
    } else if (/^(?:campus\s+)?classrooms?$|^campus\s+rooms?$/i.test(strippedNav)) {
      navTarget = { path: "/classrooms", title: "Classrooms" };
    } else if (/^semester(?:\s+(?:overview|hub))?$|^timeline$/i.test(strippedNav)) {
      navTarget = { path: "/semester", title: "Semester Overview" };
    } else if (/^calendar$|^month\s+view$/i.test(strippedNav)) {
      navTarget = { path: "/calendar", title: "Calendar" };
    } else if (/^(?:today(?:'s)?(?:\s+(?:agenda|dashboard|overview|plan))?|daily\s+(?:agenda|dashboard|overview)|agenda|dashboard|home(?:\s+screen)?|main\s+screen)$/i.test(strippedNav)) {
      navTarget = { path: "/today", title: "Today's Agenda" };
    }

    if (navTarget) {
      const reply = `Opening **${navTarget.title}**.`;
      const action = this.createAction("NAVIGATE", { path: navTarget.path }, `route:${navTarget.path}`, `Navigate to ${navTarget.title}`, `Safe navigation action: opens ${navTarget.title}.`);
      return {
        intent: "NAVIGATE_APP",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 4. WEEKLY / MONTHLY / SEMESTER ATTENDANCE REPORTS (Tier 2 Fast Batch)
    //    Guard: "check/show my attendance summary" without send/email/recurring cadence belongs to Attendance Summary (#6), NOT email report!
    const wallNow = this.toWallClock(context.localTime);
    const hasReportWord = /\b(reports?|summar(?:y|ies)|digests?|attendance\s+records?)\b/i.test(lower);
    const hasStrongVerb = /\b(send|email|mail|dispatch|generate|forward)\b/i.test(lower);
    const hasWeakVerb = /\b(schedule|set|remind|notify|give|get|want|need|enable|start|turn\s+on)\b/i.test(lower);
    const hasRecurringPeriod = /\b(daily|weekly|monthly|semester)\b/i.test(lower);
    const isReadOnlyAttendanceSummary =
      /^(?:what(?:'s|\s+is)|check|show(?:\s+me)?|tell(?:\s+me)?|view|my)\b.*\battendance\s+summary\b/i.test(lower) &&
      !hasStrongVerb &&
      !hasRecurringPeriod &&
      !/\bevery\b/i.test(lower);

    if (
      !isReadOnlyAttendanceSummary &&
      ((hasStrongVerb && (hasReportWord || /\b(attendance|report)\b/i.test(lower))) ||
        (hasReportWord && hasRecurringPeriod) ||
        (hasReportWord && hasWeakVerb && /\b(daily|weekly|monthly)\b/i.test(lower)) ||
        /\b(weekly|monthly|semester)\s+attendance\s+(report|records?|email)\b/i.test(lower) ||
        /\b(email|mail)\s+(me\s+)?(my\s+)?(weekly|monthly|attendance)\b/i.test(lower))
    ) {
      const schedule = this.parseReportSchedule(lower, wallNow);
      if (schedule) {
        return {
          intent: "UPDATE_SETTINGS",
          reply: schedule.reply,
          response: schedule.reply,
          citations: [],
          actions: schedule.actions,
          requiresConfirmation: false,
        };
      }

      let reportType = "weekly";
      if (/\b(monthly|month)\b/i.test(lower)) reportType = "monthly";
      else if (/\b(semester|term)\b/i.test(lower)) reportType = "semester";
      const reportTitle = `${reportType.charAt(0).toUpperCase() + reportType.slice(1)} Attendance Report`;

      const { reply, action } = await this.dispatchFastReport(reportType, reportTitle, context);
      const tip =
        reportType === "semester"
          ? ""
          : `\n\nWant this automatically? Tell me when, e.g. "send me the ${reportType} report every ${reportType === "monthly" ? "month on the 1st at 9 am" : "Monday at 9 am"}" or "in 5 minutes".`;
      return {
        intent: "TRIGGER_REPORT",
        reply: reply + tip,
        response: reply + tip,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 5. NEXT UPCOMING EVENT / HOLIDAY / EXAM / BREAK / FESTIVALS
    if (
      /^(?:what(?:'s|\s+is)\s+(?:the\s+|my\s+|our\s+)?)?(?:next|upcoming)\s+(?:event|events|holiday|vacation|break|exam|midsem|endsem|milestone|festival|fest)s?$/i.test(lower) ||
      /\b(?:when\s+(?:is|are|was|were)\s+(?:the\s+|my\s+|our\s+)?(?:next\s+|upcoming\s+)?(?:event|holiday|exam|break|vacation|midsem|endsem|fest|festival)s?|tell\s+me\s+(?:the\s+)?next\s+(?:upcoming\s+)?event|next\s+holiday)\b/i.test(lower) ||
      /\b(?:how\s+many\s+days\s+(?:until|to|left\s+for|before)|days\s+(?:left\s+)?(?:until|to|for)|countdown\s+to|time\s+until)\s+(?:the\s+|my\s+|our\s+)?(?:next\s+)?(?:exam|midsem|endsem|holiday|vacation|break|event|fest|festival)s?\b/i.test(lower) ||
      /\b(?:when\s+(?:is|are|was|were)\s+(?:the\s+|my\s+|our\s+)?(?:next\s+)?(?:exam|midsem|endsem|test|quiz)s?)\b/i.test(lower) ||
      /^(?:mid\s*sem(ester)?|end\s*sem(ester)?)\s+(?:date|dates|schedule|timing|when|countdowns?)$/i.test(lower) ||
      /\b(?:list\s+(?:all\s+)?(?:upcoming\s+)?(?:holidays|events|exams|fests|festivals)|what\s+(?:campus\s+)?(?:festivals?|fests?|holidays?|events?)\s+are\s+(?:coming\s+up|upcoming)|all\s+upcoming\s+(?:holidays|events|festivals))\b/i.test(lower)
    ) {
      const isExamEvent = (e: any): boolean => {
        const type = String(e.eventType || "").toLowerCase().replace(/[-_]/g, " ").trim();
        const title = String(e.title || "").toLowerCase();
        if (type.includes("holiday") || type.includes("vacation") || type.includes("break") || type.includes("fest")) return false;
        if (/\b(break|vacation|holiday|fest|festival|puja|diwali|chaturdasi|duj|jayanti|birthday)\b/i.test(title)) return false;
        if (/\b(exams?|midsem|endsem|tests?|quiz(?:zes)?|assessments?|lab\s+exams?|ct)\b/i.test(type)) return true;
        if (/\b(mid\s*sem(ester)?\s+exam|end\s*sem(ester)?\s+exam|exams?|theory\s+exam|lab\s+exam|practical\s+exam|class\s+test|cycle\s+test|unit\s+test|quiz|assessment)\b/i.test(title)) return true;
        return false;
      };

      const wantsFest = /\b(fest|fests|festival|festivals)\b/i.test(lower);
      const wantsList = /\b(list|all|what\s+(?:campus\s+)?(?:festivals?|fests?|holidays?|events?)\s+are\s+coming\s+up)\b/i.test(lower);
      const wantsBreak = /\b(break|vacation)\b/i.test(lower);
      const wantsMidBreak = /\bmidsem\b/i.test(lower) && wantsBreak;
      const wantsEndsem = /\b(end\s*sem(ester)?)\b/i.test(lower) && !wantsBreak;
      const wantsMidsem = /\b(mid\s*sem(ester)?)\b/i.test(lower) && !wantsBreak;
      const wantsHoliday = /\b(holidays?|vacations?)\b/i.test(lower);
      const wantsExam = (/\b(exams?|tests?|quiz(?:zes)?|assessments?)\b/i.test(lower) || wantsEndsem || wantsMidsem) && !wantsBreak && !wantsHoliday;

      const allEvents: any[] = (generalCtx as any).allCalendarEvents || generalCtx.nextUpcomingEvents || [];
      const upcoming: any[] = generalCtx.nextUpcomingEvents || [];

      if (wantsFest) {
        const upcomingFests = upcoming.filter(
          (e: any) =>
            String(e.eventType || "").toLowerCase().includes("fest") ||
            /\b(fest|festival|mridang|meraki|techfest|cultural|yalgaar|prabodh|carnival)\b/i.test(e.title || "")
        );
        if (upcomingFests.length > 0) {
          const list = upcomingFests
            .slice(0, 5)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in **${e.daysUntil} days**`})`)
            .join("\n");
          const reply = `Here are the upcoming campus festivals on your calendar:\n\n${list}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
        const pastFests = allEvents
          .filter((e: any) => e.isPast && (String(e.eventType || "").toLowerCase().includes("fest") || /\b(fest|festival|mridang|meraki|techfest|cultural|yalgaar)\b/i.test(e.title || "")))
          .sort((a: any, b: any) => b.date.localeCompare(a.date));
        const reply =
          pastFests.length > 0
            ? `No upcoming campus festivals are scheduled for the remainder of this semester. The most recent fest was **${pastFests[0].title}** (${pastFests[0].date}${pastFests[0].endDate ? ` – ${pastFests[0].endDate}` : ""}, ${pastFests[0].daysAgo} days ago).`
            : "You don't have any upcoming campus festivals recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (wantsMidBreak) {
        const isMidBreak = (e: any) =>
          (/\bmid\s*sem(?:ester)?\b/i.test(e.title || "") || e.eventType.includes("break") || e.eventType.includes("vacation")) &&
          /\bmid\s*sem|autumn\b/i.test(e.title || "");
        const upcomingMidBreaks = upcoming.filter(isMidBreak);
        if (upcomingMidBreaks.length > 0) {
          const top = upcomingMidBreaks[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const reply = `Your **${top.title}** is scheduled for **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
        const pastMidBreaks = allEvents.filter((e: any) => e.isPast && isMidBreak(e)).sort((a: any, b: any) => b.date.localeCompare(a.date));
        const nextGeneralBreak = upcoming.find(
          (e: any) => e.eventType.includes("vacation") || e.eventType.includes("break") || /\b(break|vacation)\b/i.test(e.title || "")
        );
        if (pastMidBreaks.length > 0) {
          const past = pastMidBreaks[0];
          const nextNote = nextGeneralBreak
            ? ` Next upcoming break: **${nextGeneralBreak.title}** on **${nextGeneralBreak.date}${nextGeneralBreak.endDate ? ` – ${nextGeneralBreak.endDate}` : ""}** (${nextGeneralBreak.daysUntil === 0 ? "today" : `in **${nextGeneralBreak.daysUntil} days**`}).`
            : "";
          const reply = `The **${past.title}** has already concluded (${past.date}${past.endDate ? ` – ${past.endDate}` : ""}, ${past.daysAgo} days ago).${nextNote}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
      }

      if (wantsMidsem) {
        const upcomingMidsems = upcoming.filter((e: any) => {
          const type = String(e.eventType || "").toLowerCase();
          const title = String(e.title || "").toLowerCase();
          return (type.includes("midsem") || /\bmid\s*sem(ester)?\b/i.test(title)) && !type.includes("break") && !title.includes("break") && !type.includes("holiday");
        });

        if (upcomingMidsems.length > 0) {
          const top = upcomingMidsems[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const moreList = upcomingMidsems
            .slice(1, 4)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
            .join("\n");
          const reply = `Your next upcoming mid-semester exam is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const pastMidsems = allEvents
          .filter((e: any) => {
            const type = String(e.eventType || "").toLowerCase();
            const title = String(e.title || "").toLowerCase();
            return e.isPast && (type.includes("midsem") || /\bmid\s*sem(ester)?\b/i.test(title)) && !type.includes("break") && !title.includes("break") && !type.includes("holiday");
          })
          .sort((a: any, b: any) => b.date.localeCompare(a.date));

        if (pastMidsems.length > 0) {
          const past = pastMidsems[0];
          const daysAgoText = past.daysAgo === 0 ? "today" : past.daysAgo === 1 ? "yesterday (1 day ago)" : `${past.daysAgo} days ago`;
          const reply = `The **${past.title}** for this semester has already concluded. It took place on **${past.date}${past.endDate ? ` – ${past.endDate}` : ""}** (${daysAgoText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const reply = "You don't have any mid-semester exams recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (wantsEndsem) {
        const upcomingEndsems = upcoming.filter((e: any) => {
          const type = String(e.eventType || "").toLowerCase();
          const title = String(e.title || "").toLowerCase();
          return (type.includes("endsem") || /\bend\s*sem(ester)?\b/i.test(title)) && !type.includes("break") && !title.includes("break") && !type.includes("holiday");
        });

        if (upcomingEndsems.length > 0) {
          const top = upcomingEndsems[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const moreList = upcomingEndsems
            .slice(1, 4)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
            .join("\n");
          const reply = `Your next upcoming end-semester exam is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const pastEndsems = allEvents
          .filter((e: any) => {
            const type = String(e.eventType || "").toLowerCase();
            const title = String(e.title || "").toLowerCase();
            return e.isPast && (type.includes("endsem") || /\bend\s*sem(ester)?\b/i.test(title)) && !type.includes("break") && !title.includes("break") && !type.includes("holiday");
          })
          .sort((a: any, b: any) => b.date.localeCompare(a.date));

        if (pastEndsems.length > 0) {
          const past = pastEndsems[0];
          const daysAgoText = past.daysAgo === 0 ? "today" : past.daysAgo === 1 ? "yesterday (1 day ago)" : `${past.daysAgo} days ago`;
          const reply = `The **${past.title}** for this semester has already concluded. It took place on **${past.date}${past.endDate ? ` – ${past.endDate}` : ""}** (${daysAgoText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const reply = "You don't have any end-semester exams recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (wantsBreak) {
        const upcomingBreaks = upcoming.filter((e: any) => {
          const type = String(e.eventType || "").toLowerCase();
          const title = String(e.title || "").toLowerCase();
          return type.includes("vacation") || type.includes("break") || /\b(break|vacation)\b/i.test(title);
        });

        if (upcomingBreaks.length > 0) {
          const top = upcomingBreaks[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const moreList = upcomingBreaks
            .slice(1, 4)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
            .join("\n");
          const reply = `Your next upcoming break / vacation is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const pastBreaks = allEvents
          .filter((e: any) => {
            const type = String(e.eventType || "").toLowerCase();
            const title = String(e.title || "").toLowerCase();
            return e.isPast && (type.includes("vacation") || type.includes("break") || /\b(break|vacation)\b/i.test(title));
          })
          .sort((a: any, b: any) => b.date.localeCompare(a.date));

        if (pastBreaks.length > 0) {
          const past = pastBreaks[0];
          const daysAgoText = past.daysAgo === 0 ? "today" : past.daysAgo === 1 ? "yesterday (1 day ago)" : `${past.daysAgo} days ago`;
          const reply = `The **${past.title}** has already ended. It ran from **${past.date}${past.endDate ? ` to ${past.endDate}` : ""}** (${daysAgoText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const reply = "You don't have any breaks or vacations recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (wantsExam) {
        const upcomingExams = upcoming.filter(isExamEvent);
        if (upcomingExams.length > 0) {
          const top = upcomingExams[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const moreList = upcomingExams
            .slice(1, 4)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
            .join("\n");
          const reply = `Your next upcoming exam is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const pastExams = allEvents.filter((e: any) => e.isPast && isExamEvent(e)).sort((a: any, b: any) => b.date.localeCompare(a.date));
        if (pastExams.length > 0) {
          const past = pastExams[0];
          const daysAgoText = past.daysAgo === 0 ? "today" : past.daysAgo === 1 ? "yesterday (1 day ago)" : `${past.daysAgo} days ago`;
          const reply = `All examinations and assessments for this term have concluded. The last conducted exam was **${past.title}** on **${past.date}${past.endDate ? ` – ${past.endDate}` : ""}** (${daysAgoText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const reply = "You don't have any upcoming exams or tests recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (wantsHoliday) {
        const upcomingHolidays = upcoming.filter((e: any) => {
          const type = String(e.eventType || "").toLowerCase();
          const title = String(e.title || "").toLowerCase();
          return type.includes("holiday") || type.includes("vacation") || /\b(holiday|diwali|puja|jayanti|chaturdasi|duj|christmas|vacation)\b/i.test(title);
        });

        if (upcomingHolidays.length > 0) {
          if (wantsList) {
            const allList = upcomingHolidays
              .slice(0, 8)
              .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
              .join("\n");
            const reply = `Here are all **${upcomingHolidays.length}** upcoming holidays & breaks on your calendar:\n\n${allList}`;
            return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
          }
          const top = upcomingHolidays[0];
          const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
          const moreList = upcomingHolidays
            .slice(1, 4)
            .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
            .join("\n");
          const reply = `Your next upcoming holiday is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const pastHolidays = allEvents
          .filter((e: any) => {
            const type = String(e.eventType || "").toLowerCase();
            const title = String(e.title || "").toLowerCase();
            return e.isPast && (type.includes("holiday") || /\b(holiday|diwali|puja|jayanti|chaturdasi|duj|christmas)\b/i.test(title));
          })
          .sort((a: any, b: any) => b.date.localeCompare(a.date));

        if (pastHolidays.length > 0) {
          const past = pastHolidays[0];
          const daysAgoText = past.daysAgo === 0 ? "today" : past.daysAgo === 1 ? "yesterday (1 day ago)" : `${past.daysAgo} days ago`;
          const reply = `The most recent holiday was **${past.title}** on **${past.date}${past.endDate ? ` – ${past.endDate}` : ""}** (${daysAgoText}).`;
          return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const reply = "You don't have any upcoming holidays recorded in your active semester calendar.";
        return { intent: "TIMETABLE_QUERY", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }

      if (upcoming.length === 0) {
        const reply = `You don't have any upcoming events recorded in your active semester calendar yet.`;
        return {
          intent: "TIMETABLE_QUERY",
          reply,
          response: reply,
          citations: [],
          actions: [],
          requiresConfirmation: false,
        };
      }

      const top = upcoming[0];
      const countdownText = top.daysUntil === 0 ? "today" : top.daysUntil === 1 ? "tomorrow (in 1 day)" : `in **${top.daysUntil} days**`;
      const moreList = upcoming
        .slice(1, 4)
        .map((e: any) => `• **${e.title}** — ${e.date}${e.endDate ? ` to ${e.endDate}` : ""} (${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil}d`})`)
        .join("\n");

      const reply = `Your next upcoming event is **${top.title}** on **${top.date}${top.endDate ? ` – ${top.endDate}` : ""}** (${countdownText}).${moreList ? `\n\n**Following up:**\n${moreList}` : ""}`;
      return {
        intent: "TIMETABLE_QUERY",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 5.5. MULTI-DAY / NEXT WEEK LEAVE SIMULATION (< 1ms Fast-Path)
    const isMultiDaySim =
      /\b(?:what\s+(?:happens\s+)?if\s+i|if\s+i|simulate)\s+(?:miss(?:ing)?|skip(?:ping)?|bunk(?:ing)?|take\s+leave\s+for|absent\s+for)\b/i.test(
        lower
      ) && /\b(week|weeks|days?|monday|tuesday|wednesday|thursday|friday)\b/i.test(lower);

    if (isMultiDaySim) {
      let daysCount = 0;
      const daysMatch = lower.match(/\b(\d+)\s*days?\b/i);
      const weeksMatch = lower.match(/\b(\d+)\s*weeks?\b/i);
      const hasNextWeek = /\bnext\s+week\b/i.test(lower);

      if (daysMatch) daysCount = Math.min(30, Math.max(1, parseInt(daysMatch[1], 10)));
      else if (weeksMatch) daysCount = Math.min(30, Math.max(1, parseInt(weeksMatch[1], 10) * 7));
      else if (hasNextWeek) daysCount = 7;

      if (daysCount > 0 && generalCtx.subjects.length > 0) {
        const start = new Date(Date.UTC(wallNow.getUTCFullYear(), wallNow.getUTCMonth(), wallNow.getUTCDate()));
        const todayDayIdx = (start.getUTCDay() + 6) % 7;
        if (hasNextWeek) {
          const daysUntilNextMon = (7 - todayDayIdx) % 7 || 7;
          start.setUTCDate(start.getUTCDate() + daysUntilNextMon);
        } else {
          start.setUTCDate(start.getUTCDate() + 1);
        }

        const holidayDates = new Set<string>();
        for (const e of context.calendarEvents || []) {
          const type = String(e.eventType || e.event_type || "").toLowerCase();
          if (e.isHoliday || type === "holiday" || type === "vacation") {
            const rawStart = e.date || e.startDate;
            const rawEnd = e.endDate || rawStart;
            const sIso = rawStart ? String(rawStart).split("T")[0] : "";
            const eIso = rawEnd ? String(rawEnd).split("T")[0] : sIso;
            if (sIso) {
              const cur = new Date(`${sIso}T00:00:00Z`);
              const end = new Date(`${eIso}T00:00:00Z`);
              while (cur <= end) {
                holidayDates.add(cur.toISOString().split("T")[0]);
                cur.setUTCDate(cur.getUTCDate() + 1);
              }
            }
          }
        }

        const missedPerSub: Record<string, number> = {};
        for (let i = 0; i < daysCount; i++) {
          const d = new Date(start.getTime() + i * 86400000);
          const iso = d.toISOString().split("T")[0];
          if (holidayDates.has(iso)) continue;
          const dIdx = (d.getUTCDay() + 6) % 7;
          for (const subId of generalCtx.weekdaySubjectMatrix[dIdx] || []) {
            missedPerSub[subId] = (missedPerSub[subId] || 0) + 1;
          }
        }

        const totalMissedSlots = Object.values(missedPerSub).reduce((a, b) => a + b, 0);
        const projOverallTot = generalCtx.overall.total + totalMissedSlots;
        const projOverallPct = projOverallTot > 0 ? (generalCtx.overall.attended / projOverallTot) * 100 : generalCtx.overall.percentage;
        const lines = generalCtx.subjects
          .filter((s) => (missedPerSub[s.id] || 0) > 0)
          .map((s) => {
            const miss = missedPerSub[s.id];
            const newTot = s.total + miss;
            const newPct = newTot > 0 ? (s.attended / newTot) * 100 : 100;
            const badge = newPct >= s.target ? `Safe (≥${s.target}%)` : `⚠️ Drops below ${s.target}%`;
            return `• **${s.name}**: −${miss} class${miss !== 1 ? "es" : ""} → **${newPct.toFixed(1)}%** (${s.attended}/${newTot}) — *${badge}*`;
          });

        const windowLabel = hasNextWeek
          ? daysMatch
            ? `the first ${daysCount} days of next week`
            : "next week"
          : `the next ${daysCount} days`;

        const reply =
          lines.length === 0
            ? `Good news! You have **0 scheduled classes** during **${windowLabel}** (accounting for weekends/holidays), so your overall attendance stays at **${generalCtx.overall.percentage.toFixed(1)}%**.`
            : `If you miss **${windowLabel}** (**${totalMissedSlots}** scheduled class${totalMissedSlots !== 1 ? "es" : ""}, holidays excluded), your overall attendance moves from **${generalCtx.overall.percentage.toFixed(1)}%** to **${projOverallPct.toFixed(1)}%** (${generalCtx.overall.attended}/${projOverallTot}):\n\n${lines.join("\n")}`;

        return {
          intent: "FORECAST_SIMULATION",
          reply,
          response: reply,
          citations: [],
          actions: [],
          requiresConfirmation: false,
        };
      }
    }

    // 6. CURRENT ATTENDANCE & SAFE BUNKS QUERY
    const isDirectAttendanceQuery =
      /^(?:what(?:'s|\s+is)\s+(?:my\s+)?)?(?:current\s+|overall\s+|total\s+)?attendance(?:\s+status|\s+percentage|\s+right\s+now|\s+summary)?$/i.test(lower) ||
      /^(?:show(?:\s+me)?\s+(?:my\s+)?|check(?:\s+my)?\s+|tell(?:\s+me)?\s+(?:my\s+)?|view(?:\s+my)?\s+)?(?:current\s+|overall\s+|total\s+)?attendance(?:\s+(?:status|percentage|summary))?(?:\s+in\s+.+)?$/i.test(lower) ||
      /^(?:am\s+i\s+safe|how\s+many\s+(?:classes|lectures|bunks)\s+(?:can\s+i\s+(?:bunk|miss|skip)|do\s+i\s+need(?:\s+to\s+attend)?))(?:\s+in\s+.+)?$/i.test(lower);

    if (isDirectAttendanceQuery && !/\b(if\s+i|next\s+week|from\s+|between\s+|tomorrow|monday|tuesday|wednesday|thursday|friday)\b/i.test(lower)) {
      const requestedTargetMatch = lower.match(/\b(?:reach|hit|get\s+to|achieve)\s+(\d{1,3})\s*%/i);
      const customTargetPct = requestedTargetMatch ? Math.min(99, Math.max(1, parseInt(requestedTargetMatch[1], 10))) : null;

      const resolvedMatch = this.resolveSubjectWithStatus(lower, context.subjects || []);
      const matchedSub = resolvedMatch.matched ? generalCtx.subjects.find((s) => s.id === resolvedMatch.id) : undefined;

      if (matchedSub) {
        const effTarget = customTargetPct ?? matchedSub.target;
        const pEff = effTarget / 100;
        const safeBunksEff = matchedSub.total > 0 && pEff > 0 ? Math.max(0, Math.floor((matchedSub.attended - pEff * matchedSub.total) / pEff)) : 0;
        const neededEff = matchedSub.total > 0 && pEff < 1 ? Math.max(0, Math.ceil((pEff * matchedSub.total - matchedSub.attended) / (1 - pEff))) : 0;
        const bufferMsg =
          matchedSub.pct >= effTarget
            ? safeBunksEff > 0
              ? `You can safely miss **${safeBunksEff}** consecutive class${safeBunksEff !== 1 ? "es" : ""} and stay above ${effTarget}%.`
              : `You are right on the edge of ${effTarget}% — missing the next class will drop you below target.`
            : `You need to attend the next **${neededEff}** consecutive class${neededEff !== 1 ? "es" : ""} to reach ${effTarget}%.`;

        const reply = `In **${matchedSub.name}${matchedSub.code ? ` (${matchedSub.code})` : ""}**, your current attendance is **${matchedSub.pct.toFixed(1)}%** (${matchedSub.attended}/${matchedSub.total} classes, Target: ${effTarget}%). ${bufferMsg}`;
        const skipCount = matchedSub.pct >= effTarget ? Math.max(1, safeBunksEff) : -neededEff;
        const projTot = matchedSub.total + Math.abs(skipCount);
        const projAtt = skipCount < 0 ? matchedSub.attended + Math.abs(skipCount) : matchedSub.attended;
        return {
          intent: "FORECAST_SIMULATION",
          reply,
          response: reply,
          citations: [],
          actions: [],
          requiresConfirmation: false,
          simulation: {
            subjectId: matchedSub.id,
            subjectName: matchedSub.name,
            skipCount,
            currentAttended: matchedSub.attended,
            currentTotal: matchedSub.total,
            projectedPercentage: projTot > 0 ? Math.round((projAtt / projTot) * 1000) / 10 : 100,
            targetPercentage: effTarget,
          },
        };
      }

      const { overall, subjects } = generalCtx;
      const overallBuffer =
        overall.percentage >= overall.target
          ? `You are **Safe** (+${(overall.percentage - overall.target).toFixed(1)}% above ${overall.target}%) with an overall buffer of **${overall.safeBunksLeft}** class${overall.safeBunksLeft !== 1 ? "es" : ""}.`
          : `You are below your ${overall.target}% target and need **${overall.classesNeededForTarget}** consecutive classes overall.`;

      const subjectLines = subjects
        .map((s) => {
          const tag =
            s.pct >= s.target
              ? s.safeBunksLeft > 0
                ? `Safe: can miss ${s.safeBunksLeft}`
                : `On edge (0 bunks)`
              : `Attend next ${s.classesNeededForTarget}`;
          return `• **${s.name}**: **${s.pct.toFixed(1)}%** (${s.attended}/${s.total}) — *${tag}*`;
        })
        .join("\n");

      const reply = `Your overall attendance is **${overall.percentage.toFixed(1)}%** (${overall.attended}/${overall.total} classes). ${overallBuffer}${subjectLines ? `\n\n**Subject Breakdown:**\n${subjectLines}` : ""}`;
      return {
        intent: "TIMETABLE_QUERY",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 7. EXPLICIT SINGLE-SUBJECT SIMULATION ("what if I miss 2 classes of DBMS", "if I attend next 3 OS classes")
    const singleSimMatch = lower.match(
      /^(?:what\s+(?:happens\s+)?if\s+i|if\s+i|simulate)\s+(miss(?:ing)?|skip(?:ping)?|bunk(?:ing)?|attend(?:ing)?)\s+(?:the\s+)?(?:next\s+)?(\d+)\s+(?:class(?:es)?|lectures?|sessions?|labs?)?\s*(?:of|in|for)?\s+(.+)$/i
    );
    if (singleSimMatch && !/\b(week|month|semester|days|monday|tuesday|wednesday|thursday|friday)\b/i.test(singleSimMatch[3])) {
      const actionVerb = singleSimMatch[1].toLowerCase();
      const count = Math.max(1, parseInt(singleSimMatch[2], 10));
      const subjectQuery = singleSimMatch[3].trim();
      const isMiss = /miss|skip|bunk/.test(actionVerb);

      const resolved = this.resolveSubject(subjectQuery, context.subjects || []);
      const subDigest = generalCtx.subjects.find((s) => s.id === resolved.id) || {
        id: resolved.id,
        name: resolved.name,
        attended: resolved.attended,
        total: resolved.total,
        pct: resolved.total > 0 ? (resolved.attended / resolved.total) * 100 : 100,
        target: resolved.target,
        safeBunksLeft: 0,
        classesNeededForTarget: 0,
      };

      const projectedTotal = subDigest.total + count;
      const projectedAttended = isMiss ? subDigest.attended : subDigest.attended + count;
      const projectedPct = projectedTotal > 0 ? (projectedAttended / projectedTotal) * 100 : 100;
      const p = subDigest.target / 100;

      let reply = "";
      if (isMiss) {
        reply = `If you miss **${count}** class${count !== 1 ? "es" : ""} of **${subDigest.name}**, your attendance moves from **${subDigest.pct.toFixed(1)}%** to **${projectedPct.toFixed(1)}%** (${projectedAttended}/${projectedTotal} classes). `;
        if (projectedPct >= subDigest.target) {
          const bunksAfter = Math.max(0, Math.floor((projectedAttended - p * projectedTotal) / p));
          reply += `You remain **safe** above your ${subDigest.target}% target with **${bunksAfter}** safe bunk${bunksAfter !== 1 ? "s" : ""} remaining.`;
        } else {
          const recoverNeeded = p < 1 ? Math.max(0, Math.ceil((p * projectedTotal - projectedAttended) / (1 - p))) : 0;
          reply += `Warning: This drops you **below your ${subDigest.target}% target**! You would need to attend **${recoverNeeded}** consecutive classes to recover.`;
        }
      } else {
        reply = `If you attend the next **${count}** class${count !== 1 ? "es" : ""} of **${subDigest.name}**, your attendance rises from **${subDigest.pct.toFixed(1)}%** to **${projectedPct.toFixed(1)}%** (${projectedAttended}/${projectedTotal} classes).`;
      }

      return {

        intent: "FORECAST_SIMULATION",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
        simulation: {
          subjectId: subDigest.id,
          subjectName: subDigest.name,
          skipCount: isMiss ? count : -count,
          currentAttended: subDigest.attended,
          currentTotal: subDigest.total,
          projectedPercentage: Math.round(projectedPct * 10) / 10,
          targetPercentage: subDigest.target,
        },
      };
    }

    // 8. EXPLICIT SHIFT / SWAP TIMETABLE COMMANDS (Tier 2 Deterministic Executor)
    const swapDaysMatch = lower.match(
      /\b(?:swap|exchange|switch)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:'s)?(?:\s+(?:schedule|timetable|classes))?\s+(?:and|with)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:'s)?(?:\s+(?:schedule|timetable|classes))?\b/i
    );
    if (swapDaysMatch) {
      const dayMap: Record<string, number> = { monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6 };
      const dayAName = swapDaysMatch[1].charAt(0).toUpperCase() + swapDaysMatch[1].slice(1).toLowerCase();
      const dayBName = swapDaysMatch[2].charAt(0).toUpperCase() + swapDaysMatch[2].slice(1).toLowerCase();
      const dayA = dayMap[swapDaysMatch[1].toLowerCase()];
      const dayB = dayMap[swapDaysMatch[2].toLowerCase()];

      const action = this.createAction(
        "SWAP_TIMETABLE_DAYS",
        { dayA, dayB },
        `timetable:${dayAName}<->${dayBName}`,
        `Swap ${dayAName} and ${dayBName} timetable schedules`,
        `Destructive action: Swaps all recurring weekly classes between ${dayAName} and ${dayBName}.`
      );
      const reply = `I have staged a timetable swap between **${dayAName}** and **${dayBName}**. Please confirm to apply.`;
      return {
        intent: "SWAP_TIMETABLE_DAYS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    const shiftSlotMatch = lower.match(
      /\b(?:shift|move|reschedule|postpone|change)\s+(.+?)\s+(?:slot|lecture|class|session|lab)\b.*?\b(?:to|at)\s+(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\b/i
    ) || lower.match(
      /\b(?:shift|move|reschedule|postpone)\s+(.+?)\s+(?:on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+)?(?:to|at)\s+(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\b/i
    );
    if (shiftSlotMatch && !/\bentire\s+day\b/i.test(lower)) {
      const resolvedSub = this.resolveSubjectWithStatus(shiftSlotMatch[1] || query, context.subjects || []);
      const dayMatch = this.extractDayOfWeek(lower, wallNow);
      const targetTimeClause = shiftSlotMatch[2] || "";
      const parsedClock = this.parseClockTime(targetTimeClause) || this.parseClockTime(`at ${targetTimeClause}`);
      if (parsedClock && (resolvedSub.matched || (context.subjects && context.subjects.length > 0))) {
        const pad = (n: number) => String(n).padStart(2, "0");
        const startTime = `${pad(parsedClock.hour)}:${pad(parsedClock.minute)}`;
        const durMins = /\b(lab|practical)\b/i.test(lower) || /\b(lab|practical)\b/i.test(resolvedSub.name) ? 100 : 50;
        const endTotalMin = parsedClock.hour * 60 + parsedClock.minute + durMins;
        const endTime = `${pad(Math.floor(endTotalMin / 60) % 24)}:${pad(endTotalMin % 60)}`;
        const activeSemId = context.activeSemesterId || "sem_active";

        const action = this.createAction(
          "SHIFT_TIMETABLE_SLOT",
          {
            semesterId: activeSemId,
            subjectId: resolvedSub.id,
            dayOfWeek: dayMatch.dayIndex,
            newStartTime: startTime,
            newEndTime: endTime,
          },
          `timetable:${resolvedSub.name} (${dayMatch.dayName})`,
          `Shift ${resolvedSub.name} slot on ${dayMatch.dayName} to ${startTime} - ${endTime}`,
          `Destructive action: Shifts recurring weekly timetable slot for ${resolvedSub.name} on ${dayMatch.dayName} to ${startTime}.`
        );
        const reply = `I have staged a timetable shift for **${resolvedSub.name}** on **${dayMatch.dayName}** to **${startTime} – ${endTime}**. Please confirm to apply.`;
        return {
          intent: "SHIFT_TIMETABLE",
          reply,
          response: reply,
          citations: [],
          actions: [action],
          requiresConfirmation: true,
        };
      }
    }

    // 8.5. ASSIGNMENT MANAGEMENT (ADD / COMPLETE / DELETE) — Run BEFORE Attendance Marking!
    const rawTrimmed = rawClean.trim();
    const prefixTokenMatch = rawTrimmed.match(/^(?:please\s+)?([a-z]{3,12})\s+(?:(?:an?|the)\s+)?([a-z]{3,14})\s+(.+?)[\s.?!]*$/i);
    const pVerbNorm = prefixTokenMatch ? this.normalizeVoiceQuery(prefixTokenMatch[1]).toLowerCase() : "";
    const pNounNorm = prefixTokenMatch ? this.normalizeVoiceQuery(prefixTokenMatch[2]).toLowerCase() : "";
    const pRestRaw = prefixTokenMatch ? prefixTokenMatch[3].trim() : "";

    const isAssignmentNoun = /^(?:assignment|task|homework|project)$/.test(pNounNorm);
    const isAddAssignment =
      Boolean(prefixTokenMatch) &&
      /^(?:add|create|new|schedule)$/.test(pVerbNorm) &&
      isAssignmentNoun &&
      !/\b(?:extra\s+class|makeup\s+class|timetable\s+slot|subject)\b/i.test(lower);

    if (isAddAssignment && pRestRaw) {
      let body = pRestRaw;
      let priority: "high" | "medium" | "low" = "medium";
      const prioMatch = body.match(/\b(?:with\s+)?(high|medium|low)\s+priority\b/i) || body.match(/\bpriority\s*[:=]?\s*(high|medium|low)\b/i);
      if (prioMatch) {
        priority = prioMatch[1].toLowerCase() as "high" | "medium" | "low";
        body = body.replace(prioMatch[0], " ").trim();
      }

      let deadlineClause = "";
      const dueIdx = body.search(/\b(?:due|by|before|deadline(?:\s+on)?)\b/i);
      let title = body;
      if (dueIdx >= 0) {
        title = body.slice(0, dueIdx).trim();
        deadlineClause = this.normalizeVoiceQuery(body.slice(dueIdx)).trim().toLowerCase();
      } else {
        title = body.trim();
      }
      title = this.stripOuterPunctuation(title);

      const rel = this.resolveRelativeDate(deadlineClause || "tomorrow", wallNow);
      const clock = this.parseClockTime(deadlineClause);
      const pad = (n: number) => String(n).padStart(2, "0");
      const h = clock ? clock.hour : 23;
      const m = clock ? clock.minute : 59;
      const deadlineIsoLocal = `${rel.dateStr}T${pad(h)}:${pad(m)}:00`;
      const timeLabel = clock ? ` at ${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}` : " at 11:59 PM";

      const subRes = this.resolveSubjectWithStatus(title, context.subjects || []);
      const payload: Record<string, any> = {
        title: title || "New Assignment",
        description: "",
        deadline: deadlineIsoLocal,
        priority,
        ...(subRes.matched ? { subjectId: subRes.id } : {}),
      };
      const action = this.createAction(
        "ADD_ASSIGNMENT",
        payload,
        `assignment:${payload.title}`,
        `Add assignment "${payload.title}" due ${rel.friendly}${timeLabel} (${priority} priority)`,
        `Creates task "${payload.title}" due ${rel.friendly}${timeLabel}.`
      );
      const reply = `I have staged adding assignment **${payload.title}** (Due: **${rel.friendly}${timeLabel}**, Priority: **${priority}**). Please confirm to save.`;
      return {
        intent: "MANAGE_ASSIGNMENTS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    const isCompleteAssignment =
      Boolean(prefixTokenMatch) &&
      /^(?:mark|set|complete|finish)$/.test(pVerbNorm) &&
      isAssignmentNoun;

    if (isCompleteAssignment && pRestRaw) {
      let rawTarget = pRestRaw;
      const tailStatusMatch = rawTarget.match(/^(.+?)\s+(?:as\s+)?([a-z]{3,12})$/i);
      if (tailStatusMatch && /^(?:completed?|done|finished)$/.test(this.normalizeVoiceQuery(tailStatusMatch[2]).toLowerCase())) {
        rawTarget = tailStatusMatch[1].trim();
      }
      const targetTitle = this.stripOuterPunctuation(rawTarget);
      const matched = this.findAssignmentByFuzzyTitle(targetTitle, context.assignments || []);
      const resolvedTitle = matched?.title || targetTitle;
      const action = this.createAction(
        "MARK_ASSIGNMENT_COMPLETED",
        { ...(matched?.id ? { assignmentId: matched.id } : {}), title: resolvedTitle },
        `assignment:${resolvedTitle}`,
        `Mark assignment "${resolvedTitle}" as completed`,
        `Marks "${resolvedTitle}" as completed in Assignments.`
      );
      const reply = `I have staged marking **${resolvedTitle}** as completed. Please confirm to update.`;
      return {
        intent: "MANAGE_ASSIGNMENTS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    const isDeleteAssignment =
      Boolean(prefixTokenMatch) &&
      /^(?:delete|remove)$/.test(pVerbNorm) &&
      isAssignmentNoun;

    if (isDeleteAssignment && pRestRaw) {
      const targetTitle = this.stripOuterPunctuation(pRestRaw);
      const matched = this.findAssignmentByFuzzyTitle(targetTitle, context.assignments || []);
      const resolvedTitle = matched?.title || targetTitle;
      const action = this.createAction(
        "DELETE_ASSIGNMENT",
        { ...(matched?.id ? { assignmentId: matched.id } : {}), title: resolvedTitle },
        `assignment:${resolvedTitle}`,
        `Delete assignment "${resolvedTitle}"`,
        `Destructive action: Permanently deletes "${resolvedTitle}".`
      );
      const reply = `I have staged deleting assignment **${resolvedTitle}**. Please confirm to proceed.`;
      return {
        intent: "MANAGE_ASSIGNMENTS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    // 9. ATTENDANCE MARKING WITH REMARKS & RELATIVE DATES
    const isMarkAttendance =
      /\b(?:mark|record|log|set)\s+(?:my\s+)?(?:attendance|me\s+)?(?:as\s+)?(present|absent|medical|on\s*duty|od|off|leave)\b/i.test(lower) ||
      /\b(?:mark|record|log|set)\s+.+?\s+(?:as\s+)?(present|absent|medical|on\s*duty|od|off|leave)\b/i.test(lower) ||
      /\b(?:i\s*am\s+(?:bunking|not\s+going|taking\s+a\s+leave)|full\s+day\s+off|taking\s+(?:a\s+)?day\s+off)\b/i.test(lower);

    if (isMarkAttendance) {
      // Split out trailing remark/reason clause BEFORE parsing attendance status so "because of teacher absent" does NOT overwrite "off"!
      const remarkSplitIdx = lower.search(/\b(?:with\s+(?:a\s+)?(?:remark|reason|note|comment)|remark|reason|note|comment|because|due\s+to)\b/i);
      const commandPart = (remarkSplitIdx >= 0 ? lower.slice(0, remarkSplitIdx) : lower).trim();

      let status = "present";
      if (/\b(off|cancelled|canceled|holiday)\b/i.test(commandPart)) status = "off";
      else if (/\b(medical|sick|doctor)\b/i.test(commandPart)) status = "medical";
      else if (/\b(on\s*duty|od|duty)\b/i.test(commandPart)) status = "od";
      else if (/\b(absent|missed|miss|not\s+going|bunking|bunk|skip)\b/i.test(commandPart)) status = "absent";

      const relDate = this.resolveRelativeDate(commandPart || lower, wallNow);
      let dateStr = relDate.dateStr;
      let friendlyDate = relDate.friendly;

      // Bare weekday modifier handling: if user said "Wednesday" without "next", prefer the most recent on/before today
      const hasFutureModifier = /\b(next|coming|upcoming|tomorrow)\b/i.test(commandPart);
      if (relDate.kind === "weekday" && !hasFutureModifier) {
        const todayStr = this.resolveRelativeDate("today", wallNow).dateStr;
        if (dateStr > todayStr) {
          const [y, m, d] = dateStr.split("-").map(Number);
          const back = new Date(Date.UTC(y, m - 1, d - 7));
          dateStr = `${back.getUTCFullYear()}-${String(back.getUTCMonth() + 1).padStart(2, "0")}-${String(back.getUTCDate()).padStart(2, "0")}`;
          const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
          const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
          const dayIdx = (back.getUTCDay() + 6) % 7;
          friendlyDate = `${dayNames[dayIdx]}, ${back.getUTCDate()} ${monthShort[back.getUTCMonth()]} ${back.getUTCFullYear()}`;
        }
      }

      // Remark extraction: supports quoted strings with apostrophes and typo-tolerant "because of ..."
      const rawBeforeEnd = query.trim();
      const quotedRemark = rawBeforeEnd.match(/(?:with\s+)?(?:remarks?|rmarks?|rmks?|reasons?|reasns?|notes?|comments?)\s*(?:is|as|:)?\s*(?:"([^"\n\r]+)"|'([^'\n\r]+)')/i);
      const unquotedRemark =
        rawBeforeEnd.match(/(?:with\s+(?:a\s+)?)?(?:remarks?|rmarks?|rmks?|reasons?|reasns?|notes?|comments?)\s*[:=\s]\s*([^,.\n\r]+)$/i) ||
        rawBeforeEnd.match(/\b(?:bec(?:au|ua|a|u)?se(?:\s+of)?|due\s+to)\s+([^,.\n\r]+)$/i);
      const extractedRemark = quotedRemark
        ? (quotedRemark[1] || quotedRemark[2] || "").trim()
        : unquotedRemark
          ? unquotedRemark[1].trim()
          : "";
      const remarks = extractedRemark ? extractedRemark.replace(/^['"]+|['"]+$/g, "").trim().slice(0, 200) : undefined;

      const isFullDay = /\b(full\s+day\s+off|all\s+classes\s+off|day\s+off|holiday\s+today)\b/i.test(commandPart);
      if (isFullDay) {
        const action = this.createAction(
          "MARK_FULL_DAY_OFF",
          { date: dateStr, ...(remarks ? { remarks } : {}) },
          `date:${dateStr}`,
          `Mark full day off on ${friendlyDate}`,
          `Destructive action: Marks all classes on ${friendlyDate} as OFF${remarks ? ` with remark "${remarks}"` : ""}.`
        );
        const reply = `I have staged an action to mark your entire day as **OFF** on **${friendlyDate}**${remarks ? ` (Remark: "${remarks}")` : ""}. Please confirm to proceed.`;
        return {
          intent: "MARK_ATTENDANCE",
          reply,
          response: reply,
          citations: [],
          actions: [action],
          requiresConfirmation: true,
        };
      }

      const resolvedSub = this.resolveSubjectWithStatus(commandPart, context.subjects || []);
      if (resolvedSub.matched && resolvedSub.id) {
        const isDestructive = status === "absent" || status === "off";
        const action = this.createAction(
          "MARK_ATTENDANCE",
          { subjectId: resolvedSub.id, date: dateStr, status, ...(remarks ? { remarks } : {}) },
          `subject:${resolvedSub.name}`,
          `Mark ${resolvedSub.name} as ${status.toUpperCase()} on ${friendlyDate}`,
          `${isDestructive ? "Destructive" : "Safe"} action: Logs ${status.toUpperCase()} for ${resolvedSub.name}${remarks ? ` (Remark: "${remarks}")` : ""}.`
        );
        if (isDestructive) {
          action.isDestructive = true;
          action.requiresConfirmation = true;
          action.category = "DESTRUCTIVE";
        }
        const reply = `${isDestructive ? "I have staged marking" : "Marked"} **${resolvedSub.name}** as **${status.toUpperCase()}** on **${friendlyDate}**${remarks ? ` (Remark: "${remarks}")` : ""}.${isDestructive ? " Please confirm to apply." : ""}`;
        return {
          intent: "MARK_ATTENDANCE",
          reply,
          response: reply,
          citations: [],
          actions: [action],
          requiresConfirmation: isDestructive,
        };
      }

      // No specific subject named (e.g. "Mark attendance as medical...", "I am bunking today..."):
      // Expand across scheduled classes on that day from timetable_slots!
      const [dy, dm, dd] = dateStr.split("-").map(Number);
      const targetDayIndex = (new Date(Date.UTC(dy, dm - 1, dd)).getUTCDay() + 6) % 7;
      const daySlots = (context.timetable_slots || []).filter((sl: any) => Number(sl.dayOfWeek) === targetDayIndex);
      const uniqueSubIds: string[] = [];
      for (const sl of daySlots) {
        if (sl.subjectId && !uniqueSubIds.includes(sl.subjectId)) uniqueSubIds.push(sl.subjectId);
      }

      const isDestructive = status === "absent" || status === "off";
      if (uniqueSubIds.length > 0) {
        const subNameById: Record<string, string> = {};
        for (const s of context.subjects || []) subNameById[s.id] = s.name;
        const actions = uniqueSubIds.map((subId) => {
          const sName = subNameById[subId] || "Scheduled Class";
          const act = this.createAction(
            "MARK_ATTENDANCE",
            { subjectId: subId, date: dateStr, status, ...(remarks ? { remarks } : {}) },
            `subject:${sName}`,
            `Mark ${sName} as ${status.toUpperCase()} on ${friendlyDate}`,
            `${isDestructive ? "Destructive" : "Safe"} action: Logs ${status.toUpperCase()} for ${sName}${remarks ? ` (Remark: "${remarks}")` : ""}.`
          );
          if (isDestructive) {
            act.isDestructive = true;
            act.requiresConfirmation = true;
            act.category = "DESTRUCTIVE";
          }
          return act;
        });
        const namesList = uniqueSubIds.map((id) => subNameById[id] || id).join(", ");
        const reply = `${isDestructive ? "I have staged marking" : "Marked"} **${uniqueSubIds.length} scheduled class${uniqueSubIds.length !== 1 ? "es" : ""}** (${namesList}) on **${friendlyDate}** as **${status.toUpperCase()}**${remarks ? ` (Remark: "${remarks}")` : ""}.${isDestructive ? " Please confirm to apply." : ""}`;
        return {
          intent: "MARK_ATTENDANCE",
          reply,
          response: reply,
          citations: [],
          actions,
          requiresConfirmation: isDestructive,
        };
      }
    }

    // 10. USER COMPLAINTS & BUG REPORTS (SUBMIT_FEEDBACK)
    const isFeedback =
      /\b(bug|glitch|crash(?:ed|ing|es)?|broken|defect|not\s+working|not\s+updating|not\s+syncing|not\s+sending|not\s+showing|not\s+playing|not\s+loading|not\s+responding|problem\s+with|issue\s+with|complaint|app\s+failed|error\s+in|froze|frozen|freeze|stuck|hang(?:ing|s)?|something\s+(?:is\s+)?wrong|disappeared|stopped\s+working)\b/i.test(lower) &&
      !/\b(how\s+do\s+i|can\s+i|what\s+is|when\s+is|ordinance|regulation|75%|policy)\b/i.test(lower);
    const isExplicitFeedback = /\b(submit\s+(?:a\s+)?(?:bug|feedback|complaint)|report\s+(?:an?\s+)?(?:bug|issue|problem)|send\s+feedback|i\s+have\s+a\s+complaint|i\s+want\s+to\s+complain)\b/i.test(lower);

    if (isFeedback || isExplicitFeedback) {
      const issueSummary = query.trim().slice(0, 100);
      const userEmail = context.userEmail;
      const userName = context.userName || "Student";
      const isBugType = /\b(bug|crash|error|broken|glitch|not\s+|issue|failed|froze|frozen|stuck|problem)\b/i.test(lower);
      const feedbackData = {
        type: isBugType ? "bug" : "feedback",
        issue: issueSummary,
        description: query.trim(),
      };

      // 1 & 2. Non-blocking ticket creation in DB + confirmation receipt email with device/location/version context
      this.dispatchFeedbackTicket(context, feedbackData).catch((err) =>
        console.error("[CustomMlCopilotService] Failed to dispatch fast-path feedback ticket:", err)
      );

      const action = this.createAction(
        "SUBMIT_FEEDBACK",
        { feedback: feedbackData, email: userEmail },
        "feedback:user",
        "Submit bug feedback to development team",
        "Safe action: Logs diagnostic feedback for AttendX developers and dispatches receipt email."
      );

      // Only navigate if the user specifically asked to open/show the feedback form/modal or attach files/screenshots
      const wantsOpenForm =
        /\b(?:open|show|launch|take\s+me\s+to|bring\s+up|go\s+to)\b.*\b(?:feedback|form|modal|screen)\b/i.test(lower) ||
        /\b(?:attach|upload)\s+(?:a\s+)?(?:screenshot|image|pic|photo|log|diagnostics?)\b/i.test(lower);

      if (wantsOpenForm) {
        const queryParams = new URLSearchParams({
          issue: issueSummary,
          description: query.trim(),
        }).toString();
        const navAction = this.createAction(
          "NAVIGATE",
          { path: `/settings/feedback?${queryParams}` },
          "route:/settings/feedback",
          "Open Feedback Form",
          "Safe navigation action: opens Feedback modal with pre-filled details."
        );
        const reply = `I've opened the feedback form for you with your report pre-filled. You can attach a screenshot or review device diagnostics before submitting.`;
        return {
          intent: "SUBMIT_FEEDBACK",
          reply,
          response: reply,
          citations: [],
          actions: [action, navAction],
          requiresConfirmation: false,
        };
      }

      const leadIn = feedbackData.type === "bug" ? "I'm sorry you're facing this issue! I've logged your report" : "Thank you for your feedback! I've logged your message";
      const reply = userEmail
        ? `${leadIn}: **"${issueSummary}"** and dispatched a confirmation receipt to **${userEmail}**. Our engineering team has received it! (If you need to attach screenshots or diagnostic logs, you can open **Settings > Send Feedback** anytime.)`
        : `${leadIn}: **"${issueSummary}"**. Our engineering team has received it! (If you need to attach screenshots or diagnostic logs, you can open **Settings > Send Feedback** anytime.)`;
      return {
        intent: "SUBMIT_FEEDBACK",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 11. BIRTHDAY KNOWLEDGE & BIRTHDAY UPDATES (< 1ms Fast-Path)
    if (/\b(birthdays?|b'?days?|b-?days?|dob|born)\b/i.test(lower)) {
      const isPublicHolidayEvent = (e: any): boolean => {
        if (!e) return false;
        if (e.isHoliday || e.isHolidayList) return true;
        const t = String(e.eventType || e.event_type || e.type || "").toLowerCase();
        if (["holiday", "restricted_holiday", "vacation", "exam", "midsem", "endsem", "ct", "lab_exam", "fest", "institute", "academic"].includes(t)) return true;
        const title = String(e.title || "").toLowerCase();
        if (/\b(guru\s+nanak|guru\s+gobind|guru\s+tegh|mahatma\s+gandhi|gandhi\s+jayanti|dr\.?\s+b\.?r\.?\s+ambedkar|ambedkar\s+jayanti|subhas\s+chandra|buddha\s+purnima|mahavir\s+jayanti|valmiki|ravidas|hazarat\s+ali|prophet|christmas|diwali|holi|eid|independence|republic|teaching\s+day|semester|break|exam|preparatory)\b/i.test(title)) return true;
        if (/\b(jayanti|utsav|divas|diwas)\b/i.test(title) && !/\bpeer|friend|classmate|my\b/i.test(title)) return true;
        return false;
      };

      const isAcademicMilestoneOther = (e: any): boolean => {
        const combined = `${e?.title || ""} ${e?.description || ""}`;
        return /\b(fee\s+payment|registration|fee\s+verification|answer[\s-]*sheets?|shortage|result\s+preparation|declaration|commencement|classes|teaching|convocation|orientation|induction|workshop|seminar|meeting|submission|feedback|enrollment|enrolment|holiday|vacation|break|exam|test|quiz|midsem|endsem|fest|assessment|absentee|makeup|compensation|calendar)\b/i.test(combined);
      };

      const isPeerBirthdayEvent = (e: any): boolean => {
        if (!e || isPublicHolidayEvent(e)) return false;
        const title = String(e.title || e.name || "");
        const desc = String(e.description || "");
        const combined = `${title} ${desc}`;
        if (/\b(birthdays?|b'?days?|b-?days?|dob)\b|🎂/i.test(combined)) return true;
        const t = String(e.eventType || e.event_type || e.type || "").toLowerCase();
        if (t === "birthday" || t === "peer_birthday") return true;
        if (t === "other" && !e.isHolidayList && !isAcademicMilestoneOther(e)) {
          return Boolean(title.trim());
        }
        return false;
      };

      const toIsoDateOnly = (val: any): string => {
        if (!val) return "";
        if (val instanceof Date) return isNaN(val.getTime()) ? "" : val.toISOString().split("T")[0];
        const s = String(val).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
        const parsed = new Date(s);
        return isNaN(parsed.getTime()) ? "" : parsed.toISOString().split("T")[0];
      };

      const diffDaysIso = (futureIso: string, baseIso: string): number => {
        const [fy, fm, fd] = futureIso.split("-").map(Number);
        const [by, bm, bd] = baseIso.split("-").map(Number);
        return Math.round((Date.UTC(fy, fm - 1, fd) - Date.UTC(by, bm - 1, bd)) / (1000 * 60 * 60 * 24));
      };

      const formatUtcDate = (iso: string, opts: Intl.DateTimeFormatOptions): string => {
        const [y, m, d] = iso.split("-").map(Number);
        if (!y || !m || !d) return iso;
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
      };

      const nextBirthdayOccurrenceIso = (rawDate: any, todayIsoStr: string): { nextIso: string; daysUntil: number } | null => {
        const baseIso = toIsoDateOnly(rawDate);
        if (!baseIso) return null;
        const [by, bm, bd] = baseIso.split("-").map(Number);
        const [ty] = todayIsoStr.split("-").map(Number);
        if (by >= ty) {
          if (baseIso < todayIsoStr) return null;
          return { nextIso: baseIso, daysUntil: diffDaysIso(baseIso, todayIsoStr) };
        }
        let candidate = `${ty}-${String(bm).padStart(2, "0")}-${String(bd).padStart(2, "0")}`;
        if (candidate < todayIsoStr) {
          candidate = `${ty + 1}-${String(bm).padStart(2, "0")}-${String(bd).padStart(2, "0")}`;
        }
        return { nextIso: candidate, daysUntil: diffDaysIso(candidate, todayIsoStr) };
      };

      const formatCountdown = (daysUntil: number): string =>
        daysUntil === 0 ? "today! 🎉" : daysUntil === 1 ? "tomorrow (in **1 day**)!" : `in **${daysUntil} days**`;

      const parseBirthdayString = (
        str: string,
        currentBirthday?: string | Date | null
      ): { isoDate: string; formatted: string; year: number } | null => {
        if (!str) return null;
        const clean = this.stripOuterPunctuation(str);

        const isoMatch = clean.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
        if (isoMatch) {
          const y = parseInt(isoMatch[1], 10);
          const m = parseInt(isoMatch[2], 10);
          const d = parseInt(isoMatch[3], 10);
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1970 && y <= 2030) {
            const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const formatted = formatUtcDate(isoDate, { month: "long", day: "numeric", year: "numeric" });
            return { isoDate, formatted, year: y };
          }
        }

        const dmyMatch = clean.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
        if (dmyMatch) {
          const p1 = parseInt(dmyMatch[1], 10);
          const p2 = parseInt(dmyMatch[2], 10);
          const y = parseInt(dmyMatch[3], 10);
          let d = p1;
          let m = p2;
          if (p2 > 12 && p1 <= 12) {
            m = p1;
            d = p2;
          }
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1970 && y <= 2030) {
            const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const formatted = formatUtcDate(isoDate, { month: "long", day: "numeric", year: "numeric" });
            return { isoDate, formatted, year: y };
          }
        }

        const monthMap: Record<string, number> = {
          jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
          apr: 4, april: 4, may: 5, june: 6, jun: 6, jul: 7, july: 7,
          aug: 8, august: 8, sep: 9, sept: 9, september: 9,
          oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
        };

        const getDefaultYear = (): number => {
          if (currentBirthday) {
            const ey = new Date(currentBirthday).getUTCFullYear();
            if (!isNaN(ey) && ey >= 1970 && ey <= 2025) return ey;
          }
          return 2004;
        };

        const mFirst = clean.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|sept|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/i);
        if (mFirst) {
          const m = monthMap[mFirst[1].toLowerCase()];
          const d = parseInt(mFirst[2], 10);
          const y = mFirst[3] ? parseInt(mFirst[3], 10) : getDefaultYear();
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const formatted = formatUtcDate(isoDate, { month: "long", day: "numeric", year: "numeric" });
            return { isoDate, formatted, year: y };
          }
        }

        const dFirst = clean.match(/\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|sept|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*,?\s*(\d{4}))?\b/i);
        if (dFirst) {
          const d = parseInt(dFirst[1], 10);
          const m = monthMap[dFirst[2].toLowerCase()];
          const y = dFirst[3] ? parseInt(dFirst[3], 10) : getDefaultYear();
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
            const isoDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            const formatted = formatUtcDate(isoDate, { month: "long", day: "numeric", year: "numeric" });
            return { isoDate, formatted, year: y };
          }
        }

        return null;
      };

      // 11a. Setting or updating birthday
      const setBdayMatch =
        lower.match(/\b(?:set|update|change|save|make|put|record|register|add)\s+(?:my\s+)?(?:birthdays?|b'?days?|dob)(?:\s+(?:date|to|as|=|is|on))?\s+([^?.!]+)/i) ||
        lower.match(/^(?:my\s+)?(?:birthdays?|b'?days?|dob)\s+(?:is|=|to)\s+([^?.!]+)/i) ||
        lower.match(/\b(?:i\s+was\s+born\s+(?:on|in))\s+([^?.!]+)/i);

      if (setBdayMatch) {
        const candidate = setBdayMatch[1].trim();
        const parsed = parseBirthdayString(candidate, context.userBirthday);
        if (parsed) {
          const { isoDate, formatted } = parsed;
          const isoPayload = `${isoDate}T00:00:00.000Z`;
          if (context.userId) {
            try {
              await prisma.user.update({
                where: { id: context.userId },
                data: { birthday: new Date(isoPayload) },
              });
              context.userBirthday = isoPayload;
            } catch (err) {
              console.error("[AIChat:BirthdayUpdate] Error updating user birthday:", err);
            }
          }
          const navAction = this.createAction("NAVIGATE", { path: "/settings/profile" }, "route:/settings/profile", "Open Profile", "Safe navigation action: opens Profile.");
          const reply = `Done, ${context.userName || "Student"}! 🎂 I have updated your birthday to **${formatted}**. You'll get a special morning greeting and celebration alert on your birthday!`;
          return {
            intent: "CHIT_CHAT",
            reply,
            response: reply,
            citations: [],
            actions: [navAction],
            requiresConfirmation: false,
          };
        }
      }

      // 11b. Asking about user's own birthday
      const isMyBirthdayQuery = (
        /\bmy\s+(?:birthdays?|b'?days?|dob)\b/i.test(lower) ||
        /\b(?:when|what)\s+(?:is\s+)?my\b/i.test(lower) ||
        /\bdo\s+you\s+(?:know|remember|have)\s+my\s+(?:birthdays?|b'?days?|dob)\b/i.test(lower) ||
        /\b(?:tell\s+me|check|show)\s+(?:my\s+)?(?:birthdays?|b'?days?|dob)\b/i.test(lower) ||
        /\bwhen\s+was\s+i\s+born\b/i.test(lower) ||
        /^(?:my\s+)?(?:birthdays?|b'?days?|dob)\??$/i.test(lower.trim())
      ) && !/\b(whose|who(?:'s|\s+has|\s+is)|anybody|anyone|peer|friend|classmate|next|upcoming|coming\s+up)\b/i.test(lower) && !/\b(?:set|update|change|save|make|put|record|register)\b/i.test(lower);

      if (isMyBirthdayQuery) {
        if (context.userBirthday) {
          const bIso = toIsoDateOnly(context.userBirthday);
          const bFormatted = formatUtcDate(bIso, { month: "long", day: "numeric", year: "numeric" });
          const reply = `Yes, ${context.userName || "Student"}! According to your profile, your birthday is **${bFormatted}**! 🎂 Let me know if you need to update it.`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
        const navAction = this.createAction("NAVIGATE", { path: "/settings/profile" }, "route:/settings/profile", "Open Profile", "Safe navigation action: opens Profile.");
        const reply = `You don't have a birthday saved in your profile yet! You can set it in **Settings > Edit Profile**, or just tell me here (e.g. "Set my birthday to November 18")! 🎂`;
        return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [navAction], requiresConfirmation: false };
      }

      const allCalendarEvents = Array.isArray(context.calendarEvents) ? context.calendarEvents : [];
      const todayIsoStr = generalCtx.todayIso;

      const buildUpcomingBirthdays = () => {
        const items: Array<{ label: string; isUser: boolean; nextIso: string; daysUntil: number; dateLabel: string }> = [];
        if (context.userBirthday) {
          const occ = nextBirthdayOccurrenceIso(context.userBirthday, todayIsoStr);
          if (occ) {
            items.push({
              label: "Yours",
              isUser: true,
              nextIso: occ.nextIso,
              daysUntil: occ.daysUntil,
              dateLabel: formatUtcDate(occ.nextIso, { month: "long", day: "numeric" }),
            });
          }
        }
        for (const e of allCalendarEvents) {
          if (!isPeerBirthdayEvent(e)) continue;
          const occ = nextBirthdayOccurrenceIso(e.date || e.startDate, todayIsoStr);
          if (!occ) continue;
          items.push({
            label: String(e.title || e.name || "Peer Birthday").trim(),
            isUser: false,
            nextIso: occ.nextIso,
            daysUntil: occ.daysUntil,
            dateLabel: formatUtcDate(occ.nextIso, { month: "long", day: "numeric" }),
          });
        }
        items.sort((a, b) => a.daysUntil - b.daysUntil || (a.isUser === b.isUser ? a.label.localeCompare(b.label) : a.isUser ? -1 : 1));
        return items;
      };

      const upcomingHolidayBirthdays = allCalendarEvents
        .filter((e: any) => {
          const startStr = toIsoDateOnly(e.date || e.startDate);
          return startStr >= todayIsoStr && isPublicHolidayEvent(e) && /\b(birthdays?|b'?days?|jayanti)\b/i.test(e.title || "");
        })
        .sort((a: any, b: any) => toIsoDateOnly(a.date || a.startDate).localeCompare(toIsoDateOnly(b.date || b.startDate)))
        .slice(0, 2);

      const holidayNote =
        upcomingHolidayBirthdays.length > 0
          ? `\n\n*(Note: ${upcomingHolidayBirthdays
              .map((h: any) => `**${h.title}** on ${formatUtcDate(toIsoDateOnly(h.date || h.startDate), { month: "long", day: "numeric" })}`)
              .join(", ")} is an official institute holiday, not a peer birthday).*`
          : "";

      // 11c. Next / Upcoming Birthdays (BOTH peer + user chronological merge)
      const isNextOrUpcomingBday =
        /\b(?:next|upcoming|coming\s+up)\s+(?:peer\s+|friend'?s?\s+)?(?:birthdays?|b'?days?)\b/i.test(lower) ||
        /\b(?:whose|who(?:'s|\s+is|\s+has)|which\s+(?:peer|friend)?'?s?)\s+(?:(?:the\s+)?next\s+)?(?:birthdays?|b'?days?)\s+(?:is\s+)?(?:next|coming\s+up|soonest)\b/i.test(lower) ||
        /\bwho\s+has\s+(?:the\s+)?next\s+(?:birthdays?|b'?days?)\b/i.test(lower) ||
        /\b(?:list|show|all)\s+(?:upcoming\s+)?(?:peer\s+)?(?:birthdays?|b'?days?)\b/i.test(lower);

      if (isNextOrUpcomingBday) {
        const combined = buildUpcomingBirthdays();
        const peersOnly = combined.filter((i) => !i.isUser);
        const userEntry = combined.find((i) => i.isUser) || null;
        const wantsList = /\b(upcoming\s+birthdays|list|all|every)\b/i.test(lower);

        if (combined.length === 0) {
          const reply = `You don't have any upcoming peer birthdays scheduled on your calendar, and your birthday isn't saved yet. Add peer birthdays in **Semester Overview > Add Event** or set yours in **Settings > Edit Profile**!${holidayNote}`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        if (wantsList) {
          const lines = combined
            .slice(0, 5)
            .map((item) => {
              const label = item.isUser ? "**Your Birthday**" : `**${item.label}**`;
              return `• ${label} — ${item.dateLabel} (${item.daysUntil === 0 ? "Today! 🎉" : item.daysUntil === 1 ? "Tomorrow!" : `in ${item.daysUntil} days`})`;
            })
            .join("\n");
          const reply = `Here are the upcoming birthdays on your calendar:\n\n${lines}${holidayNote}`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const first = combined[0];
        const asksSpecificallyPeer = /\b(peer|whose|who\s+has|friend|classmate|his|her)\b/i.test(lower);
        const sameDayMatches = combined.filter((i) => i.daysUntil === first.daysUntil);
        let reply = "";
        if (sameDayMatches.length > 1) {
          const names = sameDayMatches.map((m) => (m.isUser ? "**yours**" : `**${m.label}**`)).join(" and ");
          reply = `The next birthdays coming up are ${names} on **${first.dateLabel}** (${formatCountdown(first.daysUntil)})! 🎂`;
        } else if (first.isUser && asksSpecificallyPeer && peersOnly.length > 0) {
          const topPeer = peersOnly[0];
          reply = `Your own birthday comes up first on **${first.dateLabel}** (${formatCountdown(first.daysUntil)}), and the next peer birthday on your calendar is **${topPeer.label}** on **${topPeer.dateLabel}** (${formatCountdown(topPeer.daysUntil)})! 🎂`;
        } else if (first.isUser) {
          const peerNote =
            peersOnly.length > 0
              ? ` Next peer birthday: **${peersOnly[0].label}** on **${peersOnly[0].dateLabel}** (${formatCountdown(peersOnly[0].daysUntil)}).`
              : "";
          reply = `The next birthday coming up is **yours on ${first.dateLabel}** (${formatCountdown(first.daysUntil)})! 🎂${peerNote}`;
        } else {
          const morePeers = peersOnly.slice(1, 3).map((p) => `**${p.label}** (${p.dateLabel})`).join(", ");
          const followParts: string[] = [];
          if (morePeers) followParts.push(`Following up: ${morePeers}`);
          if (userEntry) followParts.push(`Your birthday is on **${userEntry.dateLabel}** (${formatCountdown(userEntry.daysUntil)})`);
          reply = `The next birthday coming up is **${first.label}** on **${first.dateLabel}** (${formatCountdown(first.daysUntil)})! 🎂${followParts.length ? ` ${followParts.join(". ")}.` : ""}`;
        }

        return { intent: "CHIT_CHAT", reply: reply + holidayNote, response: reply + holidayNote, citations: [], actions: [], requiresConfirmation: false };
      }

      // 11d. Specific person's birthday ("When is Raghav's birthday?", "When is Priya Didi's birthday?")
      const specificMatch =
        lower.match(/(?:when|what|is)\s+(?:is\s+)?([a-z0-9\s'-]+?)(?:'s|\s+has)?\s+(?:birthdays?|b'?days?|dob)\b/i) ||
        lower.match(/(?:when|is\s+it)\s+([a-z0-9\s'-]+?)(?:'s)?\s+(?:birthdays?|b'?days?)\b/i) ||
        lower.match(/\b([a-z0-9\s'-]+?)'s\s+(?:birthdays?|b'?days?|dob)\b/i);

      if (specificMatch) {
        const queryName = specificMatch[1].trim().toLowerCase();
        if (queryName && !/^(my|your|the|whose|who|any|anyone|anybody|next|upcoming|today)$/.test(queryName)) {
          let matchedEvent = allCalendarEvents.find((e: any) => {
            const t = String(e.title || "").toLowerCase();
            return t.includes(queryName) || queryName.split(" ").some((part) => part.length >= 3 && t.includes(part));
          });
          if (!matchedEvent) {
            const qParts = (queryName.match(/[a-z]{4,}/g) || []).filter((p) => !this.ENTITY_FUZZY_STOP_WORDS.has(p));
            let bestDist = Infinity;
            for (const e of allCalendarEvents) {
              const titleWords = (String(e.title || "").toLowerCase().match(/[a-z]{4,}/g) || []).filter(
                (w) => w !== "birthday" && w !== "bday"
              );
              for (const qp of qParts) {
                const maxDist = qp.length >= 7 ? 2 : 1;
                for (const tw of titleWords) {
                  if (qp[0] !== tw[0]) continue;
                  const d = this.boundedEditDistance(qp, tw, maxDist);
                  if (d <= maxDist && (d < bestDist || (d === bestDist && isPeerBirthdayEvent(e)))) {
                    bestDist = d;
                    matchedEvent = e;
                  }
                }
              }
            }
          }
          if (matchedEvent) {
            const baseIso = toIsoDateOnly(matchedEvent.date || matchedEvent.startDate);
            if (isPublicHolidayEvent(matchedEvent)) {
              const formatted = formatUtcDate(baseIso, { month: "long", day: "numeric" });
              const reply = `According to your calendar, **${matchedEvent.title}** is an official holiday on **${formatted}**! 🌴`;
              return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
            }
            const occ = nextBirthdayOccurrenceIso(baseIso, todayIsoStr);
            const formatted = formatUtcDate(occ ? occ.nextIso : baseIso, { month: "long", day: "numeric" });
            const timing = occ ? ` (${formatCountdown(occ.daysUntil)})` : "";
            const titleStr = String(matchedEvent.title || "").trim();
            const hasBdayWord = /\b(birthdays?|b'?days?|b-?days?)\b/i.test(titleStr);
            const reply = hasBdayWord
              ? `According to your calendar, **${titleStr}** is on **${formatted}**${timing}! 🎂`
              : `According to your calendar, **${titleStr}**'s birthday is on **${formatted}**${timing}! 🎂`;
            return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
          }
        }
      }

      // 11e. Asking whose birthday is today
      const isWhoseBirthdayQuery =
        /\b(whose|who\s+has|anybody(?:'s)?|anyone(?:'s)?|any|check)\s+(?:peer\s+)?(?:birthdays?|b'?days?)\b/i.test(lower) ||
        /\b(?:birthdays?|b'?days?)\s+(?:is\s+)?today\b/i.test(lower) ||
        /\bis\s+today\s+(?:anybody(?:'s)?|anyone(?:'s)?|a)\s+(?:birthdays?|b'?days?)\b/i.test(lower);

      if (isWhoseBirthdayQuery) {
        const todayMmDd = todayIsoStr.slice(5);
        const userBdayIso = toIsoDateOnly(context.userBirthday);
        const isUserBirthday = Boolean(userBdayIso && userBdayIso.slice(5) === todayMmDd);
        const todayPeerBdays = allCalendarEvents.filter((e: any) => {
          if (!isPeerBirthdayEvent(e)) return false;
          const s = toIsoDateOnly(e.date || e.startDate);
          return s.slice(5) === todayMmDd || s === todayIsoStr;
        });

        if (isUserBirthday && todayPeerBdays.length > 0) {
          const titles = todayPeerBdays.map((e: any) => e.title).join(", ");
          const reply = `Today is **YOUR birthday**, ${context.userName || "Student"}, AND **${titles}**'s birthday! 🎉🎂 Double celebration today!`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
        if (isUserBirthday) {
          const reply = `Today is **YOUR birthday**, ${context.userName || "Student"}! 🎉🎂 Wishing you a wonderful birthday filled with joy and academic success from the entire AttendX team!`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }
        if (todayPeerBdays.length > 0) {
          const titles = todayPeerBdays.map((e: any) => e.title).join(", ");
          const reply = `Today on your calendar: **${titles}**! 🎉🎂 Let them know you're celebrating with them today!`;
          return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
        }

        const combined = buildUpcomingBirthdays();
        const peersUpcoming = combined.filter((i) => !i.isUser).slice(0, 3);
        const userBdayStr = context.userBirthday
          ? ` Your birthday on record is **${formatUtcDate(toIsoDateOnly(context.userBirthday), { month: "long", day: "numeric" })}**.`
          : " (Set your birthday in Settings > Edit Profile).";

        const reply =
          peersUpcoming.length > 0
            ? `There are no peer birthdays scheduled for today. Upcoming on your calendar: ${peersUpcoming
                .map((p) => `**${p.label}** (${p.dateLabel}, ${p.daysUntil === 1 ? "tomorrow" : `in ${p.daysUntil}d`})`)
                .join(", ")}.${userBdayStr}`
            : `There are no peer birthdays scheduled for today.${userBdayStr}`;
        return { intent: "CHIT_CHAT", reply, response: reply, citations: [], actions: [], requiresConfirmation: false };
      }
    }

    // 12. UPCOMING EVENTS & FULL ACADEMIC CALENDAR OVERVIEW
    if (
      /\b(what\s+events|upcoming\s+events|list\s+(?:all\s+)?(?:holidays|events)|all\s+holidays|exam\s+schedule|campus\s+events?|festival\s+schedule|academic\s+calendar)\b/i.test(lower)
    ) {
      const isExamEvent = (e: any): boolean => {
        const type = String(e.eventType || "").toLowerCase().replace(/[-_]/g, " ").trim();
        const title = String(e.title || "").toLowerCase();
        if (type.includes("holiday") || type.includes("vacation") || type.includes("break") || type.includes("fest")) return false;
        if (/\b(break|vacation|holiday|fest|festival|puja|diwali|chaturdasi|duj|jayanti|birthday)\b/i.test(title)) return false;
        if (/\b(exams?|midsem|endsem|tests?|quiz(?:zes)?|assessments?|lab\s+exams?)\b/i.test(type)) return true;
        if (/\b(mid\s*sem(ester)?\s+exam|end\s*sem(ester)?\s+exam|exams?|theory\s+exam|lab\s+exam|practical\s+exam|class\s+test|cycle\s+test|unit\s+test|quiz|assessment)\b/i.test(title)) return true;
        return false;
      };

      const wantsHolidays = /\b(holidays?|vacation|break)\b/i.test(lower);
      const wantsExams = /\b(exams?|tests?|midsem|endsem)\b/i.test(lower);
      const filtered = generalCtx.nextUpcomingEvents.filter((e) => {
        if (wantsHolidays) return e.eventType.includes("holiday") || e.eventType.includes("vacation") || /holiday|vacation|jayanti|diwali|holi/i.test(e.title);
        if (wantsExams) return isExamEvent(e);
        return true;
      });
      const list = filtered.length > 0 ? filtered : generalCtx.nextUpcomingEvents;

      if (list.length > 0) {
        const top5 = list.slice(0, 5).map((e) => `• **${e.title}** (${e.date}${e.endDate ? ` – ${e.endDate}` : ""}): ${e.daysUntil === 0 ? "Today" : `in ${e.daysUntil} days`}`).join("\n");
        const navPath = wantsHolidays ? "/semester/holidays" : "/semester/events";
        const action = this.createAction("NAVIGATE", { path: navPath }, `route:${navPath}`, `Open ${wantsHolidays ? "Holidays" : "Events"}`, "Safe navigation action.");
        const reply = `Here are the upcoming ${wantsHolidays ? "holidays" : wantsExams ? "exams" : "academic events"}:\n\n${top5}\n\nOpening the calendar view for complete details.`;
        return {
          intent: "TIMETABLE_QUERY",
          reply,
          response: reply,
          citations: [],
          actions: [action],
          requiresConfirmation: false,
        };
      }
    }

    // 13. PREDICTIVE TAB & REMAINING CLASSES SIMULATION (HOLIDAY & LAST TEACHING DAY AWARE)
    if (
      /\b(simulation|remaining\s+classes|classes\s+(?:left|remaining)|how\s+many\s+lectures\s+left|last\s+(?:day\s+of\s+teaching|teaching\s+day|working\s+day)|end\s+of\s+(?:teaching|semester)|when\s+does\s+(?:the\s+)?semester\s+end)\b/i.test(lower)
    ) {
      const lastTeachingDayStr = context.lastWorkingDay || context.endDate;
      const isJustLastDayQuery = /\b(last\s+(?:day\s+of\s+teaching|teaching\s+day|working\s+day)|when\s+does\s+(?:the\s+)?semester\s+end|end\s+of\s+semester)\b/i.test(lower);

      if (isJustLastDayQuery && lastTeachingDayStr) {
        const endRel = this.resolveRelativeDate(lastTeachingDayStr, wallNow);
        const endObj = new Date(lastTeachingDayStr);
        const todayMidnight = new Date(Date.UTC(wallNow.getUTCFullYear(), wallNow.getUTCMonth(), wallNow.getUTCDate())).getTime();
        const daysLeft = Math.max(0, Math.round((endObj.getTime() - todayMidnight) / (1000 * 60 * 60 * 24)));
        const navAction = this.createAction("NAVIGATE", { path: "/predictive" }, "route:/predictive", "Open Predictive Tab", "Safe navigation action: opens Forecast.");
        const reply = `The **Last Day of Teaching** for ${context.semesterName || "this semester"} is **${endRel.friendly}** (**${daysLeft} days remaining**). After this date, preparation leaves and end-term examinations begin. Opening the **Predictive** engine.`;
        return {
          intent: "FORECAST_SIMULATION",
          reply,
          response: reply,
          citations: [],
          actions: [navAction],
          requiresConfirmation: false,
        };
      }

      // Remaining classes simulation across enrolled subjects
      if (generalCtx.subjects.length > 0) {
        const holidayDates = new Set<string>();
        (context.calendarEvents || []).forEach((e: any) => {
          const type = String(e.eventType || e.event_type || "").toLowerCase();
          const title = String(e.title || e.name || "").toLowerCase();
          if (type.includes("holiday") || type.includes("vacation") || /holiday|break|diwali|holi|jayanti/i.test(title)) {
            const startD = e.date || e.startDate;
            const endD = e.endDate || startD;
            if (startD) {
              const cur = new Date(startD);
              const end = endD ? new Date(endD) : cur;
              while (cur <= end) {
                holidayDates.add(cur.toISOString().split("T")[0]);
                cur.setDate(cur.getDate() + 1);
              }
            }
          }
        });

        const simulationLines = generalCtx.subjects.map((s) => {
          const rem = s.remainingClasses ?? Math.max(1, Math.round(s.total * 0.35));
          return `• **${s.name}**: ~**${rem}** remaining classes (holidays excluded). Current: ${s.attended}/${s.total} (${s.pct.toFixed(1)}%, Target: ${s.target}%). Safe bunks: **${s.safeBunksLeft}**.`;
        }).join("\n");

        const navAction = this.createAction("NAVIGATE", { path: "/predictive" }, "route:/predictive", "Open Predictive Tab", "Safe navigation action: opens Forecast.");
        const reply = `Here is your remaining class simulation${lastTeachingDayStr ? ` through the last teaching day (**${lastTeachingDayStr}**)` : ""}, taking into account all upcoming semester holidays:\n\n${simulationLines}\n\nOpening the **Predictive** tab for deep interactive projections.`;
        return {
          intent: "FORECAST_SIMULATION",
          reply,
          response: reply,
          citations: [],
          actions: [navAction],
          requiresConfirmation: false,
        };
      }
    }

    // 14. TIMETABLE ALERTS & NOTIFICATION CONFIG (Class Reminders, Show Location, Next Class Heads-up, End of Day Summary)
    const alertUpdates: {
      classReminderOffset?: number;
      showLocation?: boolean;
      notifyNextClassOnEnd?: boolean;
      endOfDaySummary?: boolean;
    } = {};
    const alertNotes: string[] = [];

    // A. Class Reminder Lead Time: 5, 10, 15 min or Off / Never (-1)
    const reminderLeadMatch =
      lower.match(/\b(?:switch|set|change|turn|make)?\s*(?:the\s+)?(?:class\s+reminders?|lecture\s+alerts?|reminder\s+offset|time\s+before\s+class)\s*(?:to\s+|as\s+)?(5|10|15|off|never|none|disable)\s*(?:min(?:ute)?s?)?\b/i) ||
      lower.match(/\b(?:switch|change)\s+(?:from\s+)?\d+\s*(?:min(?:ute)?s?)?\s+(?:to\s+|into\s+)(5|10|15|off|never|none)\s*(?:min(?:ute)?s?)?\b/i) ||
      lower.match(/\b(?:remind|notify)\s+me\s+(5|10|15)\s*(?:minutes?|mins?)\s+before\b/i) ||
      lower.match(/\b(5|10|15)\s*(?:minutes?|mins?)\s+(?:before\s+class|class\s+reminder)\b/i) ||
      lower.match(/\b(?:turn\s+off|disable|stop|no)\s+(?:class\s+reminders?|lecture\s+alerts?)\b/i);

    if (reminderLeadMatch) {
      const rawVal = (reminderLeadMatch[1] || "off").toLowerCase();
      if (/^(off|never|none|disable)$/.test(rawVal) || /turn\s+off|disable|stop|no/.test(reminderLeadMatch[0])) {
        alertUpdates.classReminderOffset = -1;
        alertNotes.push("turned **OFF** class reminders (no pre-lecture alerts)");
      } else {
        const mins = parseInt(rawVal, 10);
        if ([5, 10, 15].includes(mins)) {
          alertUpdates.classReminderOffset = mins;
          alertNotes.push(`set class reminder lead time to **${mins} minutes before class**`);
        }
      }
    }

    // B. Show Location (Include room in notifications)
    if (
      /\b(?:don'?t|do\s+not|stop|hide|remove|disable|turn\s+off|no|without|not)\s+(?:include|including|show|showing|display|displaying)?\s*(?:the\s+)?(?:room\s+location|room|location|classroom)(?:\s+(?:in|from)\s+(?:notifications?|alerts?))?\b/i.test(lower) ||
      /\b(?:hide|remove|disable)\s+(?:room(?:\s+location)?|location)(?:\s+(?:in|from)\s+(?:notifications?|alerts?))?\b/i.test(lower)
    ) {
      alertUpdates.showLocation = false;
      alertNotes.push("configured notifications to **hide room location**");
    } else if (
      /\b(?:include|including|show|showing|display|displaying|add|adding|enable|turn\s+on|with)\s+(?:the\s+)?(?:room(?:\s+location)?|location|classroom)\s+(?:in|on)\s+(?:the\s+)?(?:notifications?|alerts?)\b/i.test(lower) ||
      /\b(?:turn\s+on\s+show\s+location|show\s+room|include\s+location)\b/i.test(lower)
    ) {
      alertUpdates.showLocation = true;
      alertNotes.push("configured notifications to **include room location**");
    }

    // C. Next Class Heads-up (Notify when current class ends)
    if (
      /\b(?:don'?t|do\s+not|stop|disable|turn\s+off|no|i\s+do\s+not\s+want|without)\s+(?:want\s+)?(?:the\s+)?(?:next\s+class\s+)?heads[\s-]*up\b/i.test(lower) ||
      /\b(?:don'?t|do\s+not|stop)\s+notify(?:ing)?\s+(?:me\s+)?when\s+(?:current\s+)?class\s+ends\b/i.test(lower)
    ) {
      alertUpdates.notifyNextClassOnEnd = false;
      alertNotes.push("turned **OFF** the Next Class Heads-up alert");
    } else if (
      /\b(?:enable|turn\s+on|activate|start|i\s+want)\s+(?:the\s+)?(?:next\s+class\s+)?heads[\s-]*up\b/i.test(lower) ||
      /\bnotify\s+(?:me\s+)?when\s+(?:current\s+)?class\s+ends\b/i.test(lower)
    ) {
      alertUpdates.notifyNextClassOnEnd = true;
      alertNotes.push("turned **ON** the Next Class Heads-up alert (notifying when classes end)");
    }

    // D. End of Day Summary ('Done for the day' alert)
    if (
      /\b(?:don'?t|do\s+not|stop|disable|turn\s+off|no|i\s+do\s+not\s+want|without)\s+(?:the\s+)?(?:end\s+of\s+day(?:\s+summary)?|done\s+for\s+the\s+day(?:\s+alert)?|daily\s+completion(?:\s+alert)?)\b/i.test(lower)
    ) {
      alertUpdates.endOfDaySummary = false;
      alertNotes.push("turned **OFF** the End of Day Summary alert");
    } else if (
      /\b(?:enable|turn\s+on|activate|start|i\s+want)\s+(?:the\s+)?(?:end\s+of\s+day(?:\s+summary)?|done\s+for\s+the\s+day(?:\s+alert)?)\b/i.test(lower)
    ) {
      alertUpdates.endOfDaySummary = true;
      alertNotes.push("turned **ON** the End of Day Summary alert ('Done for the day')");
    }

    if (Object.keys(alertUpdates).length > 0) {
      const actions: ActionPayload[] = [];
      if (alertUpdates.classReminderOffset !== undefined && Object.keys(alertUpdates).length === 1) {
        actions.push(
          this.createAction(
            "CHANGE_CLASS_REMINDER_OFFSET",
            { offsetMinutes: alertUpdates.classReminderOffset },
            "settings:timetable-alerts",
            `Set class reminder offset to ${alertUpdates.classReminderOffset === -1 ? 'Off' : `${alertUpdates.classReminderOffset} min`}`,
            "Safe action: Updates lecture notification lead time."
          )
        );
      } else {
        actions.push(
          this.createAction(
            "UPDATE_TIMETABLE_ALERTS",
            alertUpdates,
            "settings:timetable-alerts",
            "Update timetable alert preferences",
            "Safe action: Customizes notification lead times, room display, and heads-up alerts."
          )
        );
      }
      const reply = `Done! I have ${alertNotes.join(" and ")}. Your alarms and local notifications have been rescheduled immediately.`;
      return {
        intent: "UPDATE_SETTINGS",
        reply,
        response: reply,
        citations: [],
        actions,
        requiresConfirmation: false,
      };
    }

    return null;
  }

  /**
   * Pre-computes a compact multi-day simulation summary for Tier 3 Gemini calls
   * when the user asks about missing N days/weeks or a date range.
   */
  private static computeMultiDaySimulationBlock(
    query: string,
    generalCtx: ReturnType<typeof CustomMlCopilotService.buildGeneralContext>
  ): string {
    const lower = query.toLowerCase();
    if (!/\b(if i|what if|miss|skip|bunk|leave|trip|vacation|absent for|next \d+ days|next week)\b/i.test(lower)) {
      return "";
    }

    let daysCount = 0;
    const daysMatch = lower.match(/(\d+)\s*days?/i);
    const weeksMatch = lower.match(/(\d+)\s*weeks?/i);
    if (daysMatch) daysCount = Math.min(30, Math.max(1, parseInt(daysMatch[1], 10)));
    else if (weeksMatch) daysCount = Math.min(30, Math.max(1, parseInt(weeksMatch[1], 10) * 7));
    else if (/\bnext week\b/i.test(lower)) daysCount = 7;

    if (daysCount <= 0 || generalCtx.subjects.length === 0) return "";

    const start = new Date(`${generalCtx.todayIso}T00:00:00`);
    const missedPerSub: Record<string, number> = {};
    for (let i = 0; i < daysCount; i++) {
      const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
      const dayIdx = (d.getDay() + 6) % 7;
      const subIds = generalCtx.weekdaySubjectMatrix[dayIdx] || [];
      for (const id of subIds) {
        missedPerSub[id] = (missedPerSub[id] || 0) + 1;
      }
    }

    const lines = generalCtx.subjects
      .filter((s) => (missedPerSub[s.id] || 0) > 0)
      .map((s) => {
        const miss = missedPerSub[s.id];
        const newTot = s.total + miss;
        const newPct = newTot > 0 ? (s.attended / newTot) * 100 : 100;
        return `- ${s.name}: misses ${miss} class(es) -> ${s.attended}/${newTot} (${newPct.toFixed(1)}%, Target: ${s.target}%, ${newPct >= s.target ? "SAFE" : "DROPS BELOW TARGET"})`;
      });

    if (lines.length === 0) return "";
    return `[PRECOMPUTED_${daysCount}_DAY_LEAVE_SIMULATION]\n${lines.join("\n")}`;
  }

  /**
   * Main entrypoint for processing user queries using 3-Tier Fast-Path + Gemini 3.7/3.8-Flash router
   */
  public static async process(
    query: string,
    context: CopilotContext = {},
    masterPrompt?: string
  ): Promise<CopilotResponse> {
    if (!this.isWarmedUp) {
      this.warmup();
    }

    // Preserve toxic guardrail (0ms) - Raw & Pre-Starred Matching
    const TOXIC_PATTERN =
      /\b(fuck|fucking|fucker|shit|bullshit|bitch|bitching|asshole|dick|dickhead|cunt|slut|whore|bastard|motherfucker|stfu|dumbass|idiot|retard|fag|nigger|nigga|madarchod|mc|behenchod|bhenchod|bc|bhosdike|bhosdiwale|bhosda|chutiya|chutiye|gaand|gandu|gandwe|lavde|laude|lodu|lode|lund|jhantu|harami|kamina|kamine|saala|saale|randi|raand|tatte|jhaat|bakchod|bakchodi|gaandmara|gandmara)\b|(?:^|\s|[.,!?])(f[\*]{2,}[a-z]?|f[\*]+(?:ing|er|ed|g)?|b[\*]{2,}[a-z]?|s[\*]{2,}[a-z]?|a[\*]{2,}[a-z]?|d[\*]{2,}[a-z]?|m[\*]{2,}[a-z]?|c[\*]{2,}[a-z]?|l[\*]{2,}[a-z]?)(?:$|\s|[.,!?])|[\u0900-\u097F]*(?:चूतिया|मादरचोद|बहनचोद|भोसड़ीके|भोसड़ीवाले|गांडू|गांड|लौड़े|लवड़े|लंड|हरामी|कमीना|रंडी|झांट|बकचोद|चूत|गाली)[\u0900-\u097F]*/i;
    if (TOXIC_PATTERN.test(query)) {
      const reply =
        "I'm here to help you manage your attendance, timetable, assignments, and academic queries for AttendX. Please keep our conversation respectful so I can assist you effectively.";
      return {
        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // Tier 0: Build Pre-Computed General Context Snapshot (< 1ms)
    const generalCtx = this.buildGeneralContext(context);

    // Tier 1 & Tier 2: Deterministic Fast-Path Router (< 15ms-80ms, 0 Gemini API latency)
    const fastResult = await this.tryFastPath(query, context, generalCtx);
    if (fastResult) {
      console.info(`[AIChat:FastPath] Resolved "${query}" via deterministic fast-path (${fastResult.intent})`);
      return fastResult;
    }

    let parsed: any = null;

    if (process.env.GEMINI_API_KEY) {
      try {
        const recentHistoryText = (context.history || [])
          .slice(-2)
          .map((m: any) => m.content || m.text || "")
          .join(" ");
        const normalizedForOrd = this.normalizeVoiceQuery(`${query} ${recentHistoryText}`);
        const needsOrdinance = /\b(policy|ordinance|regulation|rule|75%|55%|l grade|r grade|i grade|m grade|grade|cgpa|sgpa|credit|minor|honors|leave|medical|on-duty|od|hostel|ragging|mess|rebate|curfew|in-timing|10:00|9:30|malpractice|supplementary|exam|scholarship|debar|condonation|relaxation)\b/i.test(normalizedForOrd);
        const relevantOrd = needsOrdinance ? this.searchOrdinance(normalizedForOrd) : null;
        const ordContext = relevantOrd ? `[RELEVANT ORDINANCE]\nSection: ${relevantOrd.section}\nTitle: ${relevantOrd.title}\nText: ${relevantOrd.summary}` : "";
        const precomputedSimBlock = this.computeMultiDaySimulationBlock(query, generalCtx);

        const systemPrompt = `You are AttendX AI Copilot, the intelligent academic advisor and intent router for AttendX (created by Naman Rai).
Analyze the student's query and app context, classify their intent into exactly ONE of the supported intents, formulate a helpful, concise, friendly reply, and stage any corresponding actions.

CRITICAL - Multi-Turn Dialog Context:
- The student may reply with short affirmations, confirmations, follow-ups, or continuations (e.g. "yes", "no", "yeah", "yep", "sure", "do it", "why?", "tell me more", "what about lab?", "and tomorrow?").
- ALWAYS inspect the Prior Dialog History to understand what the student is answering or continuing.
- If the previous Copilot turn asked a question or proposed a simulation/action and the user says "yes" or "sure", fulfill that proposed action or simulation.
- Never answer short conversational follow-ups in a vacuum or treat them as unrelated requests.

CRITICAL: Return ONLY a valid JSON object matching the schema below. No markdown wrapping or backticks.

App UI Structure Rules:
- Subjects are managed at \`/subjects\`. Use this screen to view overall semester attendance, check all attendance logs, history, and subject-specific details.
- Timetable slots are managed at \`/timetable\`.
- Semesters are managed at \`/semester\`. Use this screen to view the academic calendar timeline, upcoming events, countdowns, and holidays (both fixed and restricted).
- Calendar Color Codes: Dots indicate attendance status (Green dot = Attended/Present, Red dot = Missed/Absent, Purple dot = Mixed, Yellow dot = Off/Cancelled, Gray dot = Not marked/future). Colored rings/borders around a date indicate academic events (e.g., Red/Orange for exams, Teal/Cyan for holidays, Fuchsia for fests).

Supported Intents:
1. CHIT_CHAT: Greetings, conversational pleasantries, small talk, questions about creator (Naman Rai), assistant identity, or the user's personal profile (like their name or birthday provided in the context).
2. APP_FAQ: Questions about AttendX features (peer sync, backups, import/export, notifications, offline mode, settings).
3. POLICY_RAG: Questions regarding college academic regulations, IIIT Una ordinances, 75% attendance rule, shortage grades (L grade: 55-75%, R grade: <55%), leave rules (9-day medical leave), 5% relaxation, on-duty (OD) rules, hostel in-timing (10:00 PM), mess rebate (N-2 days), anti-ragging, exams (rules), or grading (rules). DO NOT use this for asking WHEN an exam is; use TIMETABLE_QUERY for dates.
4. SUBMIT_FEEDBACK: Bug reports, user feedback, complaints, or feature requests.
5. NAVIGATE_APP: Requests to navigate to specific app screens (timetable, settings, reports, calendar, forecast/predictive, today/agenda, assignments, peer-sync, semester, subjects).
6. UPDATE_SETTINGS: Requests to change app settings (switch theme to dark/light, change reminder frequency).
7. TIMETABLE_QUERY: Queries about scheduled lectures, classes today/tomorrow, timetable lookup, holidays, exam dates, or important academic dates (ALWAYS read from "Upcoming Events" in the Master Context).
8. FORECAST_SIMULATION: Explicit hypothetical questions (e.g., "what if I miss", "can I bunk", "how many classes do I need"). DO NOT use for definitive statements like "I am not going". (For multi-day vacations, your text reply MUST breakdown exactly how many classes of each specific subject will be missed, and warn if any individual subject drops below its target!)
9. TRIGGER_REPORT: Requests to email or send attendance report, summary, or analytics to the student. (IMPORTANT: You MUST state in your reply that you are generating and emailing the report to them).
10. MARK_ATTENDANCE: Explicitly recording attendance. If the user says "I am not going" or "I am bunking today", stage a MARK_ATTENDANCE action with status="absent" (omit subjectId to mark all classes). Use MARK_FULL_DAY_OFF ONLY when classes are officially cancelled/holiday, not when skipping.
11. SHIFT_TIMETABLE: Rescheduling, postponing, or shifting a SINGLE timetable slot to another time or day.
17. SWAP_TIMETABLE_DAYS: Swapping the entire timetable of one day with another (e.g. swap Monday and Friday).
18. SHIFT_TIMETABLE_DAY: Moving an entire day's timetable to another day (e.g. move tomorrow's timetable to Friday).
15. ADD_TIMETABLE_SLOT: Adding a new recurring weekly slot to the timetable.
16. REMOVE_TIMETABLE_SLOT: Removing a specific recurring weekly slot from the timetable.
14. ADD_EXTRA_CLASS: Scheduling a makeup class, extra lecture, or additional lab session on a specific date and time.
12. MODIFY_SUBJECTS: Adding a new subject, updating its name/color, or removing/dropping a subject from the timetable/enrollment.
13. MODIFY_TARGET: Changing individual subject target or global attendance target percentage.
19. MANAGE_ASSIGNMENTS: Adding, marking completed, updating, or deleting academic assignments and deadlines.

Action Types & Payloads:
- Safe Actions (executed immediately):
  * NAVIGATE: { "path": string } (e.g. "/report", "/timetable", "/settings/profile", "/settings/devices", "/settings/peer-sync", "/settings/contact", "/settings/app-info", "/settings/feedback", "/settings/changelog", "/settings/backup", "/semester/timeline", "/semester/events", "/semester/holidays", "/predictive", "/today")
  * READ_STATS: {}
  * FILTER_VIEW: { "filter": string }
  * SET_SIMULATION_PREVIEW: { "subjectId": string, "skipCount": number }
  * SWITCH_THEME: { "theme": "dark" | "light" | "system" }
  * SHARE_APP: {}
  * CHANGE_REMINDER_FREQUENCY: { "frequency": "Never"|"Daily"|"Weekly"|"Monthly"|"Yearly", "subValue"?: string }
      - For Weekly: subValue = day abbreviation e.g. "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"
      - For Monthly: subValue = day-of-month as string e.g. "1", "15", "28"
      - For Yearly: subValue = month abbreviation e.g. "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
  * CHANGE_SUMMARY_TIME: { "time": "HH:MM", "bracket"?: "Daily"|"Weekly"|"Monthly"|"Yearly" } (e.g. "20:00" for 8 PM; bracket = which frequency tier this time applies to; if not specified, defaults to current active frequency)
  * CHANGE_CLASS_REMINDER_OFFSET: { "offsetMinutes": number } (-1 for off/never, 5, 10, or 15)
  * UPDATE_TIMETABLE_ALERTS: { "classReminderOffset"?: number (-1 for off, 5, 10, 15), "showLocation"?: boolean, "notifyNextClassOnEnd"?: boolean, "endOfDaySummary"?: boolean }
  * MARK_ATTENDANCE: { "subjectId": string, "date": "YYYY-MM-DD", "status": "present" | "absent" | "medical" | "od" | "off" } (For relative days like 'Wednesday', default to the most recent occurrence on or before today unless the user says next/upcoming/tomorrow. ALWAYS take dates from the [DATE REFERENCE] table; never compute them yourself.).
  * TRIGGER_REPORT: { "type": "weekly" | "monthly" | "semester" | "custom", "title"?: "string", "startDate"?: "YYYY-MM-DD", "endDate"?: "YYYY-MM-DD" }
  * SUBMIT_FEEDBACK: { "type": string, "description": string, "issue": string }
- Destructive Actions (flagged as requiresConfirmation=true):
  * REMOVE_SUBJECT: { "subjectId": string }
  * DROP_SUBJECT_FROM_TIMETABLE: { "slotId": string, "subjectId": string }
  * REMOVE_ATTENDANCE: { "subjectId": string, "date": "YYYY-MM-DD" } (Default to most recent past occurrence if relative day is used; take dates from the [DATE REFERENCE] table.)
  * MARK_FULL_DAY_OFF: { "date": "YYYY-MM-DD" }
  * ADD_EXTRA_CLASS: { "subjectId": string, "date": "YYYY-MM-DD", "startTime": "HH:MM", "endTime": "HH:MM", "reason": "string" } (If only a start time is provided, assume duration is 50 mins for lectures or 100 mins for labs. Use 24-hour format).
  * SHIFT_TIMETABLE_SLOT: { "subjectId": string, "dayOfWeek": number (0=Monday, ..., 6=Sunday), "newDayOfWeek"?: number (0=Monday, ..., 6=Sunday), "newStartTime": string, "newEndTime": string }
  * ADD_TIMETABLE_SLOT: { "subjectId": string, "dayOfWeek": number (0=Monday, ..., 6=Sunday), "startTime": "HH:MM", "endTime": "HH:MM", "room"?: "string", "slotType"?: "lecture"|"practical" }
  * REMOVE_TIMETABLE_SLOT: { "subjectId": string, "dayOfWeek": number (0=Monday, ..., 6=Sunday), "startTime": "HH:MM" }
  * SWAP_TIMETABLE_DAYS: { "dayA": number (0=Mon), "dayB": number (0=Mon) }
  * SHIFT_TIMETABLE_DAY: { "sourceDay": number (0=Mon), "targetDay": number (0=Mon) }
  * ADD_SUBJECT: { "name": string, "code": string, "target": number }
  * UPDATE_SUBJECT: { "subjectId": string, "updates": { "name"?: string, "colorHex"?: string, "code"?: string, "faculty"?: string, "credits"?: number } }
  * CHANGE_TARGET: { "subjectId": string, "target": number }
  * CHANGE_GLOBAL_TARGET: { "target": number }
  * ADD_ASSIGNMENT: { "title": string, "deadline": "YYYY-MM-DDTHH:MM:SSZ", "subjectId"?: string, "description"?: string, "priority"?: "low"|"medium"|"high" }
  * MARK_ASSIGNMENT_COMPLETED: { "assignmentId"?: string, "title"?: string }
  * DELETE_ASSIGNMENT: { "assignmentId"?: string, "title"?: string }

Response JSON Schema:
{
  "intent": "CHIT_CHAT" | "APP_FAQ" | "POLICY_RAG" | "SUBMIT_FEEDBACK" | "NAVIGATE_APP" | "UPDATE_SETTINGS" | "TIMETABLE_QUERY" | "FORECAST_SIMULATION" | "TRIGGER_REPORT" | "MARK_ATTENDANCE" | "SHIFT_TIMETABLE" | "MODIFY_SUBJECTS" | "MODIFY_TARGET" | "ADD_EXTRA_CLASS" | "ADD_TIMETABLE_SLOT" | "REMOVE_TIMETABLE_SLOT" | "SWAP_TIMETABLE_DAYS" | "SHIFT_TIMETABLE_DAY",
  "reply": "string (clear, conversational response to the student)",
  "citations": ["string (e.g. section references if policy question)"],
  "simulation": {
    "subjectName": "string",
    "skipCount": number,
    "currentAttended": number,
    "currentTotal": number,
    "projectedPercentage": number,
    "targetPercentage": number
  },
  "feedback": {
    "type": "bug" | "feature" | "feedback" | "general",
    "description": "string",
    "issue": "string"
  },
  "actions": [
    {
      "type": "string",
      "target": "string",
      "description": "string",
      "impact": "string",
      "payload": {}
    }
  ]
}`;

        const subjectsSummary = (context.subjects || [])
          .map((s) => `  * ${s.name} (ID: ${s.id}${s.code ? `, Code: ${s.code}` : ""}): ${s.attended || 0}/${s.total || 0} (${(s.percentage || 0).toFixed(1)}%, Target: ${s.target || 75}%)`)
          .join("\n") || "  None enrolled";

        const subMap = (context.subjects || []).reduce((acc: any, s: any) => {
          acc[s.id] = s.name;
          return acc;
        }, {});
        
        const timetableSummary = (context.timetable_slots || [])
          .map((slot) => {
             const dayName = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][parseInt(slot.dayOfWeek) || 0] || slot.dayOfWeek;
             return `  * ${dayName} ${slot.startTime}-${slot.endTime}: ${subMap[slot.subjectId] || slot.subjectId} (${slot.type || 'Class'})`;
          })
          .join("\n") || "  No timetable slots found";

        const extraClassesSummary = (context.historyLogs || [])
          .filter((log: any) => log.isExtra && log.status === "not_marked")
          .map((log: any) => `  * ${log.date} ${log.startTime || ''}: ${subMap[log.subjectId] || log.subjectName || log.subjectId} (Extra Class)`)
          .join("\n");

        const historyBlock = context.history && context.history.length > 0
          ? `Prior Dialog History:\n${context.history.slice(-10).map((m: any) => `${m.role === 'user' ? 'Student' : 'Copilot'}: ${m.content || m.text || ''}`).join('\n')}\n\n`
          : "";

        const userPrompt = `${historyBlock}User Query: "${query}"
Context:
- User Name: ${context.userName || "Student"}
- Birthday: ${context.userBirthday || "Not provided"}
- Current Route: ${context.currentRoute || "/today"}
- Local Time: ${context.localTime || new Date().toISOString()}
- Overall Attendance: ${context.overallPercentage ?? 100}% (${context.totalAttended ?? 0}/${context.totalClasses ?? 0} classes)
- Target Attendance: ${context.targetPercentage ?? 75}%
- Enrolled Subjects:
${subjectsSummary}
- Weekly Timetable:
${timetableSummary}
${extraClassesSummary ? `- Upcoming Extra Classes:\n${extraClassesSummary}` : ""}

${ordContext}`;

        // Master context consolidated without duplication
        const dateReferenceBlock = this.buildDateReferenceBlock(query, context.localTime);
        const extraBlocks = [ordContext, precomputedSimBlock, dateReferenceBlock].filter(Boolean).join("\n\n");
        const fullPrompt = masterPrompt
          ? `${extraBlocks ? extraBlocks + "\n\n" : ""}${masterPrompt}`
          : `${userPrompt}\n\n${[precomputedSimBlock, dateReferenceBlock].filter(Boolean).join("\n\n")}`;

        const response = await AIManager.generateContent({
          model: "gemini-3.8-flash",
          contents: fullPrompt,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: "application/json",
            temperature: 0.1,
            thinkingConfig: { thinkingBudget: 0 },
          },
        });

        const responseText = response.text || "{}";
        console.info(`[AIChat:GeminiRaw] Response received (${responseText.length} chars):`, responseText.length > 500 ? responseText.slice(0, 500) + "..." : responseText);
        const match = responseText.match(/\{[\s\S]*\}/);
        const cleaned = match ? match[0] : "{}";
        parsed = JSON.parse(cleaned);
      } catch (err: any) {
        console.warn("[CustomMlCopilotService] Gemini router failed or threw error:", err?.message || err);
        
        // If it's a JSON parse error, try to fallback gracefully to APP_FAQ rather than completely failing
        if (err instanceof SyntaxError) {
           return {

             intent: "APP_FAQ",
             reply: "I understood your question, but I had trouble formatting my response. Could you rephrase it?",
             response: "JSON parsing error on Gemini response",
             citations: [],
             actions: [],
             requiresConfirmation: false
           };
        }
        
        // Explicitly handle fallback when Gemini API times out, 429s, or fails
        console.warn("[CustomMlCopilotService] Gemini call encountered an error or timeout, seamlessly falling back to deterministic offline engine:", err?.message || err);
        return await this.fallbackProcess(query, context);
      }
    } else {
      console.warn("[CustomMlCopilotService] GEMINI_API_KEY is not configured, using fallback intent router.");
    }

    if (!parsed) {
      return await this.fallbackProcess(query, context);
    }

    let intent: IntentType = parsed.intent || "CHIT_CHAT";
    let reply: string = parsed.reply || "I have processed your request.";
    const citations: string[] = Array.isArray(parsed.citations) ? parsed.citations : [];
    const simulation = parsed.simulation;

    // Map actions through ActionPolicyMatrix
    const rawActions: any[] = Array.isArray(parsed.actions) ? parsed.actions : [];
    const validatedActions: ActionPayload[] = [];
    let requiresConfirmation = false;

    for (const raw of rawActions) {
      if (!raw || !raw.type) continue;
      
      // Strict Path Validation for NAVIGATE actions to prevent external redirects / XSS
      if (raw.type === "NAVIGATE" && raw.payload?.path) {
        const allowedPaths = ["/today", "/calendar", "/timetable", "/subjects", "/semester", "/predictive", "/report", "/reports", "/settings", "/assignments", "/peer-sync", "/classrooms", "/wrap", "/replay", "/whats-new"];
        if (raw.payload.path === "/reports") raw.payload.path = "/report";
        const isAllowed = allowedPaths.some(p => raw.payload.path === p || raw.payload.path.startsWith(`${p}/`));
        if (!isAllowed) {
           console.warn(`[CustomMlCopilotService] Blocked unauthorized NAVIGATE path: ${raw.payload.path}`);
           continue; // Drop the action
        }
      }

      const action = this.createAction(
        raw.type,
        raw.payload || {},
        raw.target || "system",
        raw.description || raw.type,
        raw.impact
      );
      if (action.requiresConfirmation) {
        requiresConfirmation = true;
      }
      validatedActions.push(action);
    }

    // Connect Email Hooks (Requirement R4)
    // 1. TRIGGER_REPORT (Fast Single-Batch Query & Non-Blocking Dispatch)
    const reportAction = validatedActions.find((a) => a.type === "TRIGGER_REPORT");
    if (intent === "TRIGGER_REPORT" || reportAction) {
      const reportType = reportAction?.payload?.type || "weekly";
      const reportTitle =
        reportAction?.payload?.title ||
        `${reportType.charAt(0).toUpperCase() + reportType.slice(1)} Attendance Report`;

      const { reply: fastReply, action: generatedAction } = await this.dispatchFastReport(
        reportType,
        reportTitle,
        context,
        reportAction?.payload?.startDate,
        reportAction?.payload?.endDate
      );
      reply = fastReply;
      if (!reportAction) {
        validatedActions.push(generatedAction);
      }
    }

    // 2. SUBMIT_FEEDBACK
    if (intent === "SUBMIT_FEEDBACK" || validatedActions.some((a) => a.type === "SUBMIT_FEEDBACK")) {
      let userEmail = context.userEmail || "";
      let userName = context.userName || "Student";
      if (context.userId) {
        try {
          const user = await prisma.user.findUnique({
            where: { id: context.userId },
            select: { email: true, name: true },
          });
          if (user) {
            userEmail = user.email || userEmail;
            userName = user.name || userName;
          }
        } catch (dbErr) {
          console.error("[CustomMlCopilotService] Failed to query user for feedback email:", dbErr);
        }
      }

      const feedbackData = {
        type: parsed.feedback?.type || "feedback",
        description: parsed.feedback?.description || query,
        issue: parsed.feedback?.issue || "Copilot User Feedback",
      };

      await this.dispatchFeedbackTicket(context, feedbackData).catch((err) =>
        console.error("[CustomMlCopilotService] Failed to dispatch feedback ticket:", err)
      );

      if (!validatedActions.some((a) => a.type === "SUBMIT_FEEDBACK")) {
        validatedActions.push(
          this.createAction(
            "SUBMIT_FEEDBACK",
            { feedback: feedbackData, email: userEmail },
            "support:feedback",
            "Submit user feedback and send confirmation email",
            "Safe action: Logs feedback ticket and dispatches receipt email."
          )
        );
      }
    }

    // 3. MARK_ATTENDANCE Validation (Check if class exists on timetable)
    const attendanceActions = validatedActions.filter(a => a.type === "MARK_ATTENDANCE");
    const missingSubjects: string[] = [];
    let targetDateForPrompt = "";

    for (let i = attendanceActions.length - 1; i >= 0; i--) {
      const action = attendanceActions[i];
      if (!action.payload?.subjectId && action.payload?.date && context.userId) {
        // Bulk mark request for the entire day
        const targetDateStr = action.payload.date;
        targetDateForPrompt = targetDateStr;
        const agenda = await AttendanceService.getTodayAgenda(context.userId, targetDateStr);
        
        const origIndex = validatedActions.indexOf(action);
        if (origIndex > -1) {
          validatedActions.splice(origIndex, 1);
        }

        if (agenda.length === 0) {
           const friendlyDate = new Date(targetDateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
           reply = `You don't have any classes scheduled on ${friendlyDate}!`;
           intent = "TIMETABLE_QUERY" as IntentType;
        } else {
           agenda.forEach(item => {
              if (item.type !== 'manual') {
                 validatedActions.push({
                   id: `act-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                   type: "MARK_ATTENDANCE",
                   category: "SAFE",
                   isDestructive: false,
                   requiresConfirmation: false,
                   target: `date:${targetDateStr}`,
                   description: `Mark ${item.subject.name} as ${action.payload.status}`,
                   impact: "Safe update",
                   payload: {
                      subjectId: item.subject.id,
                      date: targetDateStr,
                      status: action.payload.status,
                      timetableSlotId: item.id,
                      remarks: "Marked by AttendX Copilot"
                   }
                 });
              }
           });
        }
      } else if (action.payload?.subjectId && action.payload?.date && context.userId) {
        const targetDateStr = action.payload.date;
        targetDateForPrompt = targetDateStr;
        const agenda = await AttendanceService.getTodayAgenda(context.userId, targetDateStr);
        
        const existsOnAgenda = agenda.some(item => 
          item.subject.id === action.payload.subjectId && 
          item.type !== "manual"
        );

        if (!existsOnAgenda) {
          const subject = context.subjects?.find(s => s.id === action.payload.subjectId);
          const subjectName = subject?.name || "the class";
          missingSubjects.push(subjectName);
          
          action.type = "ADD_EXTRA_CLASS";
          action.category = "DESTRUCTIVE";
          action.requiresConfirmation = true;
          action.isDestructive = true;
          
          action.payload = {
             subjectId: action.payload.subjectId,
             date: targetDateStr,
             startTime: "00:00",
             endTime: "00:00",
             reason: "AI auto-generated Extra Class",
             markStatus: action.payload.status,
             remarks: "Marked by AttendX Copilot"
          };
        }
      }
    }

    if (missingSubjects.length > 0) {
      const friendlyDate = new Date(targetDateForPrompt).toLocaleDateString('en-US', { weekday: 'long' });
      reply = `There are no classes scheduled for ${missingSubjects.join(", ")} on ${friendlyDate}. Would you like me to add them as Extra Classes and mark them?`;
    }

    // 4. MARK_FULL_DAY_OFF Validation (Check if any classes exist on that day)
    const fullDayOffActions = validatedActions.filter(a => a.type === "MARK_FULL_DAY_OFF");
    let noClassesDayStr = "";
    
    for (let i = fullDayOffActions.length - 1; i >= 0; i--) {
      const action = fullDayOffActions[i];
      if (action.payload?.date && context.userId) {
        const targetDateStr = action.payload.date;
        const agenda = await AttendanceService.getTodayAgenda(context.userId, targetDateStr);
        
        if (agenda.length === 0) {
          noClassesDayStr = targetDateStr;
          const index = validatedActions.indexOf(action);
          if (index > -1) {
            validatedActions.splice(index, 1);
          }
        }
      }
    }

    if (noClassesDayStr) {
      const friendlyDate = new Date(noClassesDayStr).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      reply = `You don't have any classes scheduled on ${friendlyDate}, so there is no need to mark a full day off!`;
      intent = "TIMETABLE_QUERY" as IntentType;
    }

    // 5. REMOVE_ATTENDANCE Validation (Check if the attendance log actually exists)
    const removeActions = validatedActions.filter(a => a.type === "REMOVE_ATTENDANCE");
    let missingLogSubject = "";
    let missingLogDate = "";

    for (let i = removeActions.length - 1; i >= 0; i--) {
      const action = removeActions[i];
      if (action.payload?.subjectId && action.payload?.date && context.userId) {
        const targetDateStr = action.payload.date;
        const subjectId = action.payload.subjectId;
        const agenda = await AttendanceService.getTodayAgenda(context.userId, targetDateStr);
        
        const hasLog = agenda.some(item => 
           item.subject.id === subjectId && 
           item.status !== "not_marked" && 
           item.status !== null
        );

        if (!hasLog) {
          missingLogDate = targetDateStr;
          const subject = context.subjects?.find(s => s.id === subjectId);
          missingLogSubject = subject?.name || "that class";
          
          const index = validatedActions.indexOf(action);
          if (index > -1) {
            validatedActions.splice(index, 1);
          }
        }
      }
    }

    if (missingLogSubject && missingLogDate) {
      const friendlyDate = new Date(missingLogDate).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      reply = `You don't have any attendance marked for ${missingLogSubject} on ${friendlyDate}!`;
      intent = "TIMETABLE_QUERY" as IntentType;
    }

    let semesterProjection = undefined;
    if (intent === "FORECAST_SIMULATION" && /(rest of semester|last working day|till the end|remaining classes|all remaining)/i.test(query)) {
      const isAttend = /(attend|attending|go to)/i.test(query);
      const subjectsWithRemaining = (context.subjects || []).filter((s: any) => s.remainingClasses && s.remainingClasses > 0);
      
      if (subjectsWithRemaining.length > 0) {
        semesterProjection = {
          skipCountPerSubject: isAttend ? 0 : -1, // We map this in UI. 0 means attend all remaining, -1 means miss all remaining.
          endDate: context.endDate || new Date().toISOString().split('T')[0],
          subjects: subjectsWithRemaining.map((s: any) => {
            const currentAtt = s.attended || 0;
            const currentTot = s.total || 0;
            const projectedTotal = currentTot + s.remainingClasses!;
            const projectedAttended = isAttend ? currentAtt + s.remainingClasses! : currentAtt;
            const projectedPercentage = projectedTotal > 0 ? (projectedAttended / projectedTotal) * 100 : 100;
            return {

              subjectId: s.id,
              subjectName: s.name,
              remainingClasses: s.remainingClasses!,
              projectedPercentage,
              targetPercentage: s.target || context.targetPercentage || 75
            };
          })
        };
        
        reply = `I have projected your attendance until the end of the semester. Assuming you ${isAttend ? "attend" : "miss"} all remaining classes, here is your forecast.`;
      }
    }

    if (intent === "FORECAST_SIMULATION" && simulation && /(every week|per week|a week|from now on|till the end|rest of semester)/i.test(query)) {
      if (!context.endDate) {
        reply = "I don't have your semester's end date configured. Please tell me your last working day so I can calculate this correctly.";
        // Clear simulation so it doesn't render incorrectly
        for (const key in simulation) delete simulation[key];
      } else {
        const start = new Date(context.localTime || new Date());
        const end = new Date(context.endDate);
        const diffTime = Math.max(0, end.getTime() - start.getTime());
        const diffWeeks = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24 * 7)));
        
        let perWeek = simulation.skipCount || 1; 
        const isAttend = /(attend|attending|go to)/i.test(query) && !/(miss|skip|bunk)/i.test(query);
        if (isAttend && perWeek > 0) perWeek = -perWeek;
        
        simulation.skipCount = perWeek * diffWeeks;
        
        const currentTot = simulation.currentTotal || 0;
        const currentAtt = simulation.currentAttended || 0;
        
        const projectedTotal = currentTot + Math.abs(simulation.skipCount);
        const projectedAttended = simulation.skipCount < 0 
          ? currentAtt + Math.abs(simulation.skipCount) 
          : currentAtt;
          
        simulation.projectedPercentage = projectedTotal > 0 ? (projectedAttended / projectedTotal) * 100 : 100;
        
        reply = `Assuming there are about ${diffWeeks} weeks left until ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${isAttend ? 'attending' : 'missing'} ${Math.abs(perWeek)} class(es) per week means you will ${isAttend ? 'attend' : 'miss'} a total of ${Math.abs(simulation.skipCount)} classes. Here is your preview!`;
      }
    }

    if (intent === "FORECAST_SIMULATION" && simulation && /(how many|how much).*?(need|require|reach|get to|can i miss|can i skip|afford to miss)/i.test(query)) {
      const match = query.match(/(\d+)\s*%/);
      const targetPct = match ? parseInt(match[1]) : (simulation.targetPercentage || 75);
      
      const subject = (context.subjects || []).find((s: any) => 
        s.id === simulation.subjectId || 
        (simulation.subjectName && s.name.toLowerCase() === simulation.subjectName.toLowerCase())
      ) || { remainingClasses: 0 };
      
      const currentAtt = simulation.currentAttended || 0;
      const currentTot = simulation.currentTotal || 0;
      const remaining = subject.remainingClasses || 0;
      const currentPct = currentTot > 0 ? (currentAtt / currentTot) * 100 : 100;
      
      // Helper to append date warning
      const appendDateWarning = (msg: string) => {
        if (!context.endDate || remaining === 0) {
          return msg + ` (Note: I couldn't verify your remaining classes. Please ensure your 'Last Teaching Day' is set in the Forecast tab!)`;
        }
        return msg;
      };

      if (targetPct >= 100 && currentAtt < currentTot) {
        reply = `It's mathematically impossible to reach exactly 100% since you have already missed classes.`;
        for (const key in simulation) delete simulation[key];
      } else {
        const requiredClasses = Math.ceil(((targetPct / 100) * currentTot - currentAtt) / (1 - (targetPct / 100)));
        
        if (requiredClasses <= 0) {
          // User is above target, so calculate how many they can miss
          const safeToMiss = Math.floor((currentAtt - (targetPct / 100) * currentTot) / (targetPct / 100));
          
          if (safeToMiss > 0) {
            reply = appendDateWarning(`In ${simulation.subjectName}, you currently have ${currentAtt} attended out of ${currentTot} classes (${currentPct.toFixed(2)}%). You can safely miss ${safeToMiss} consecutive class(es) and still stay at or above ${targetPct}%.`);
            simulation.skipCount = safeToMiss; // positive means miss
            const finalTot = currentTot + safeToMiss;
            simulation.projectedPercentage = finalTot > 0 ? (currentAtt / finalTot) * 100 : 100;
          } else {
            reply = appendDateWarning(`You are exactly at ${targetPct}% in ${simulation.subjectName || 'this subject'}. If you miss any more classes, you will drop below your target.`);
            simulation.skipCount = 1;
            simulation.projectedPercentage = ((currentAtt) / (currentTot + 1)) * 100;
          }
        } else if (remaining > 0 && requiredClasses > remaining) {
          reply = `In ${simulation.subjectName}, you need ${requiredClasses} consecutive classes to reach ${targetPct}%. However, there are only ${remaining} classes left in the semester, making it mathematically impossible to reach this target.`;
          simulation.skipCount = -remaining;
          const finalAtt = currentAtt + remaining;
          const finalTot = currentTot + remaining;
          simulation.projectedPercentage = finalTot > 0 ? (finalAtt / finalTot) * 100 : 100;
        } else {
          reply = appendDateWarning(`In ${simulation.subjectName}, you currently have ${currentAtt} attended out of ${currentTot} classes (${currentPct.toFixed(2)}%). To reach ${targetPct}% attendance, you need to attend the next ${requiredClasses} consecutive classes.`);
          simulation.skipCount = -requiredClasses; // negative means attend
          const finalAtt = currentAtt + requiredClasses;
          const finalTot = currentTot + requiredClasses;
          simulation.projectedPercentage = finalTot > 0 ? (finalAtt / finalTot) * 100 : 100;
        }
      }
    }

    // Return the final payload
    let finalSimulation = undefined;
    if (!semesterProjection && simulation && Object.keys(simulation).length > 0) {
      finalSimulation = simulation;
    }

    return {

      intent,
      reply,
      response: reply,
      citations,
      actions: validatedActions,
      requiresConfirmation,
      simulation: finalSimulation,
      semesterProjection,
    };
  }

  /**
   * Graceful fallback intent router when Gemini API is unavailable or offline
   */
  private static async fallbackProcess(query: string, context: CopilotContext): Promise<CopilotResponse> {
    const normalized = this.normalizeVoiceQuery(query);
    const lower = normalized.toLowerCase();
    // Wall-clock Date (UTC fields = user's local fields) so relative dates are timezone-safe
    const localDate = this.toWallClock(context.localTime);

    // 1. CHIT_CHAT
    const greetingPattern = /^\s*(hi+|he+y+|hello+|heya|howdy|sup|yo|namaste|greetings|good\s+(morning|afternoon|evening|day|night)|how\s+(are|r)\s+(you|u|ya)|how\s+do\s+you\s+do|how('s|\s+is)\s+it\s+going|how\s+are\s+you\s+doing|what('s|\s+is)\s+up|whats\s+up|who\s+(are|r)\s+(you|u)|what\s+is\s+your\s+name|what('s|\s+is)\s+your\s+name|who\s+(made|created|built|developed)\s+(you|u)|what\s+can\s+you\s+do|tell\s+me\s+about\s+yourself|what\s+are\s+you|thank(s|\s+you|\s+u|\s+you\s+so\s+much)?|thx|appreciate\s+it|bye(\s+bye)?|goodbye|see\s+(you|ya)|cya|take\s+care|ok(ay)?|cool|nice|awesome|great)[\s.?!]*$/i;
    if (greetingPattern.test(lower) || /^(hi|hello|hey|greetings)/i.test(lower)) {
      const userName = context.userName || "Student";
      let reply = `Hello ${userName}! I'm AttendX AI, your personal academic companion created by Naman Rai. How can I assist you with your classes, attendance, or timetable today?`;
      if (/\b(who (made|created|built|developed) you)\b/i.test(lower)) {
        reply = `I am AttendX AI, created and developed by Naman Rai as your intelligent in-app academic companion and policy advisor for IIIT Una.`;
      } else if (/\b(who (are|r) you|what is your name|what('s| is) your name)\b/i.test(lower)) {
        reply = `Hello ${userName}! I am AttendX AI, your intelligent academic companion and policy advisor for IIIT Una, created by Naman Rai.`;
      }
      return {

        intent: "CHIT_CHAT",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 2. TRIGGER_REPORT
    if (/(send|email|dispatch|mail|generate)\s+.*?(report|summary|attendance report)/i.test(lower) || /(report to my email|email my report)/i.test(lower)) {
      let reportType = "weekly";
      if (/\b(semester|term)\b/i.test(lower)) reportType = "semester";
      else if (/\b(monthly|month)\b/i.test(lower)) reportType = "monthly";
      let reportTitle = reportType.charAt(0).toUpperCase() + reportType.slice(1) + " Attendance Report";
      let userEmail = context.userEmail || "";
      let userName = context.userName || "Student";
      if (context.userId) {
        try {
          const user = await prisma.user.findUnique({
            where: { id: context.userId },
            select: { email: true, name: true },
          });
          if (user) {
            userEmail = user.email || userEmail;
            userName = user.name || userName;
          }
        } catch (dbErr) {
          console.error("[CustomMlCopilotService] Error fetching user in fallback:", dbErr);
        }
      }

      const stats = {
        overallPercentage: context.overallPercentage ?? 100,
        weeklyAttended: context.totalAttended ?? 0,
        weeklyTotal: context.totalClasses ?? 0,
        subjects: context.subjects || [],
      };

      let reply = `I have prepared your ${reportType} attendance report summary.`;
      if (userEmail) {
        try {
          let mailRes: { success: boolean; data?: any; error?: any };
          if (reportType === "monthly") {
             mailRes = await EmailService.sendMonthlyReport(userEmail, userName, stats);
          } else if (reportType === "weekly") {
             mailRes = await EmailService.sendWeeklyReport(userEmail, userName, stats);
          } else {
             mailRes = await EmailService.sendCustomReport(userEmail, userName, stats, reportTitle);
          }
          if (mailRes?.success) {
            reply = `I have dispatched your detailed ${reportType} attendance report to ${userEmail}.`;
          } else {
            reply = `I prepared your ${reportType} report, but email delivery to ${userEmail} failed (${mailRes?.error?.message || 'Delivery error'}).`;
          }
        } catch (mailErr: any) {
          console.error("[CustomMlCopilotService] Error sending report email in fallback:", mailErr);
          reply = `I prepared your ${reportType} report, but an error occurred while emailing it.`;
        }
      } else {
        reply = `I prepared your ${reportType} attendance report, but no email address is linked to your account.`;
      }

      const action = this.createAction(
        "TRIGGER_REPORT",
        { email: userEmail, stats, type: reportType },
        userEmail ? `email:${userEmail}` : "user:report",
        `Send ${reportType} attendance report to ${userEmail || "registered email"}`,
        `Safe action: Dispatches ${reportType} attendance report email.`
      );

      return {

        intent: "TRIGGER_REPORT",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 3. SUBMIT_FEEDBACK
    if (/\b(bug|bugs|feedback|suggest|suggestion|suggestions|complaint|complaints|issue|glitch|error)\b/i.test(lower) || /(issue with|problem with|bug with)/i.test(lower)) {
      let userEmail = context.userEmail || "";
      let userName = context.userName || "Student";
      if (context.userId) {
        try {
          const user = await prisma.user.findUnique({
            where: { id: context.userId },
            select: { email: true, name: true },
          });
          if (user) {
            userEmail = user.email || userEmail;
            userName = user.name || userName;
          }
        } catch (dbErr) {
          console.error("[CustomMlCopilotService] Error fetching user in fallback:", dbErr);
        }
      }

      const feedbackData = {
        type: lower.includes("bug") ? "bug" : "feedback",
        description: query,
        issue: "User Feedback submitted via AI Copilot",
      };

      await this.dispatchFeedbackTicket(context, feedbackData).catch((err) =>
        console.error("[CustomMlCopilotService] Error dispatching fallback feedback ticket:", err)
      );

      const action = this.createAction(
        "SUBMIT_FEEDBACK",
        { feedback: feedbackData, email: userEmail },
        "support:feedback",
        "Submit user feedback and send confirmation email",
        "Safe action: Logs feedback ticket and dispatches receipt email."
      );
      const reply = "Thank you for your feedback! It has been logged and sent to the AttendX engineering team.";

      return {

        intent: "SUBMIT_FEEDBACK",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 4. NAVIGATE_APP
    const strippedNav = lower
      .replace(/^(?:can\s+you(?:\s+please)?|could\s+you(?:\s+please)?|would\s+you|please|pls|i\s+want\s+to|i\s+need\s+to|help\s+me(?:\s+to)?|let\s+me|just)\s+/i, "")
      .replace(/^(?:navigate(?:\s+to)?|open(?:\s+up)?|go\s+to|take\s+me\s+to|show(?:\s+me)?|view|switch\s+to|display|check(?:\s+out)?|bring\s+up|launch|see|head\s+to)\s+/i, "")
      .replace(/^(?:all\s+)?(?:the|my|our)\s+/i, "")
      .replace(/\s+(?:please|pls|for\s+me|now|right\s+now|asap|screen|tab|page|view|modal|section|form|dialog)$/i, "")
      .replace(/^[\s"'“”‘’`.,;:!?~_/\\()[\]{}\-]+|[\s"'“”‘’`.,;:!?~_/\\()[\]{}\-]+$/g, "")
      .trim();

    let navTarget: { path: string; title: string } | null = null;

    if (/^(?:(?:semester|mid[\s-]?semester|end[\s-]?sem|my)\s+)?(?:wrap|replay|wrapped|year\s+in\s+review)$/i.test(strippedNav)) {
      navTarget = { path: "/wrap", title: "Semester Replay / Wrap" };
    } else if (/^(?:(?:exam|semester|holiday|academic|event|upcoming)\s+)?countdowns?$|^countdown(?:\s+timers?)?$/i.test(strippedNav)) {
      navTarget = { path: "/semester/countdowns", title: "Semester Countdowns" };
    } else if (/^(?:(?:semester|academic|upcoming|college)\s+)?holidays?$|^holiday\s+list$/i.test(strippedNav)) {
      navTarget = { path: "/semester/holidays", title: "Semester Holidays" };
    } else if (/^(?:(?:semester|academic|upcoming|calendar)\s+)?events?$|^academic\s+calendar$|^event\s+list$/i.test(strippedNav)) {
      navTarget = { path: "/semester/events", title: "Semester Events" };
    } else if (/^(?:(?:class|weekly|daily)\s+)?(?:timetable|time\s*table|schedule|routine)$/i.test(strippedNav)) {
      navTarget = { path: "/timetable", title: "Timetable" };
    } else if (/^(?:edit\s+)?profile$|^my\s+account$|^user\s+profile$/i.test(strippedNav)) {
      navTarget = { path: "/settings/profile", title: "Profile Settings" };
    } else if (/^(?:(?:linked|active|connected|logged\s*in)\s+)?(?:devices|sessions)$/i.test(strippedNav)) {
      navTarget = { path: "/settings/devices", title: "Linked Devices" };
    } else if (/^peer\s*[- ]?sync$|^friends\s+sync$|^data\s+transfer$/i.test(strippedNav)) {
      navTarget = { path: "/settings/peer-sync", title: "Peer Sync Settings" };
    } else if (/^(?:(?:send|give|open|show|submit)\s+)?feedback(?:\s+(?:form|page|screen|tab|dialog|modal))?$|^report\s+(?:a\s+)?(?:bug|issue)$/i.test(strippedNav)) {
      const extraDesc = query.replace(/^(?:(?:please\s+)?(?:navigate(?:\s+to)?|open(?:\s+up)?|go\s+to|take\s+me\s+to|show(?:\s+me)?(?:\s+my)?|view(?:\s+my)?)\s+)?(?:the\s+)?(?:feedback|issue|bug)(?:\s+(?:screen|form|modal|page|tab))?(?:\s*(?:about|regarding|for|:)\s*)?/i, "").trim();
      navTarget = {
        path: extraDesc.length > 2 ? `/settings/feedback?issue=${encodeURIComponent(extraDesc.slice(0, 60))}&description=${encodeURIComponent(extraDesc)}` : "/settings/feedback",
        title: "Feedback",
      };
    } else if (/^changelog$|^what'?s\s+new$|^update\s+history$|^release\s+notes$/i.test(strippedNav)) {
      navTarget = { path: "/settings/changelog", title: "Update History" };
    } else if (/^contact(?:\s+us)?$|^support$/i.test(strippedNav)) {
      navTarget = { path: "/settings/contact", title: "Contact Us" };
    } else if (/^faqs?$|^help(?:\s+(?:desk|center|&?\s*support))?$/i.test(strippedNav)) {
      navTarget = { path: "/settings/faq", title: "FAQ" };
    } else if (/^(?:app\s+)?(?:settings|preferences|options)$/i.test(strippedNav)) {
      navTarget = { path: "/settings", title: "Settings" };
    } else if (/^(?:(?:detailed|attendance|analytics)\s+)?reports?$|^analytics$|^bunk\s+calculator$|^attendance\s+stats?$/i.test(strippedNav)) {
      navTarget = { path: "/report", title: "Attendance Reports" };
    } else if (/^(?:attendance\s+)?(?:forecast|predictive|prediction)(?:\s+engine)?$|^what\s*if\s+calculator$/i.test(strippedNav)) {
      navTarget = { path: "/predictive", title: "Predictive Forecast" };
    } else if (/^(?:my\s+)?(?:subjects?|courses?)$|^attendance\s+cards?$/i.test(strippedNav)) {
      navTarget = { path: "/subjects", title: "Subjects" };
    } else if (/^(?:(?:pending|upcoming|academic|my)\s+)?(?:assignments?|tasks?)$|^todo(?:\s*list)?$|^homework$/i.test(strippedNav)) {
      navTarget = { path: "/assignments", title: "Assignments" };
    } else if (/^(?:campus\s+)?classrooms?$|^campus\s+rooms?$/i.test(strippedNav)) {
      navTarget = { path: "/classrooms", title: "Classrooms" };
    } else if (/^semester(?:\s+(?:overview|hub))?$|^timeline$/i.test(strippedNav)) {
      navTarget = { path: "/semester", title: "Semester Overview" };
    } else if (/^calendar$|^month\s+view$/i.test(strippedNav)) {
      navTarget = { path: "/calendar", title: "Academic Calendar" };
    } else if (/^(?:today(?:'s)?(?:\s+(?:agenda|dashboard|schedule|classes|attendance|routine|overview|plan))?|daily\s+(?:agenda|dashboard|schedule|overview)|agenda|dashboard|home(?:\s+screen)?|main\s+screen)$/i.test(strippedNav)) {
      navTarget = { path: "/today", title: "Today's Agenda" };
    }

    if (navTarget) {
      const reply = `Navigating to ${navTarget.title}.`;
      const action = this.createAction("NAVIGATE", { path: navTarget.path }, `route:${navTarget.path}`, `Navigate to ${navTarget.title}`, `Safe navigation action: opens ${navTarget.title}.`);
      return {
        intent: "NAVIGATE_APP",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 5. UPDATE_SETTINGS
    if (/(switch to (dark|light) theme|theme to (dark|light)|change theme|switch theme)/i.test(lower)) {
      const isDark = lower.includes("dark");
      const theme = isDark ? "dark" : "light";
      const action = this.createAction("SWITCH_THEME", { theme }, "theme:ui", `Switch app theme to ${theme}`, "Safe action: Updates theme preference.");
      const reply = `Switched theme preference to ${theme}.`;
      return {

        intent: "UPDATE_SETTINGS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 6. TIMETABLE_QUERY
    if (/(what|how many)\s+(class|classes|lecture|lectures)/i.test(lower) || /(schedule|timetable)( today| tomorrow| on)?/i.test(lower) || /(my classes today|my classes tomorrow)/i.test(lower)) {
      const dayMatch = this.extractDayOfWeek(lower, localDate);
      const reply = `Here is your schedule for ${dayMatch.dayName}. Check your timetable view for room allocations.`;
      const action = this.createAction("READ_STATS", { day: dayMatch.dayName }, `timetable:${dayMatch.dayName}`, `Read schedule for ${dayMatch.dayName}`, "Safe action: Queries timetable.");
      return {

        intent: "TIMETABLE_QUERY",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 7. FORECAST_SIMULATION
    if (/(if i miss|simulate|what if i (miss|attend|skip)|can i bunk|how many classes can i bunk|what will my percentage be)/i.test(lower)) {
      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      const targetPct = resolvedSubject.target || context.targetPercentage || 75;
      const currentAttended = resolvedSubject.attended ?? context.totalAttended ?? 20;
      const currentTotal = resolvedSubject.total ?? context.totalClasses ?? 25;
      const currentPct = currentTotal > 0 ? (currentAttended / currentTotal) * 100 : 100;

      const countMatch = lower.match(/(\d+)\s*(classes|lectures|days|sessions)/i);
      const count = countMatch ? parseInt(countMatch[1], 10) : 2;
      const isMiss = !/(attend|attending|go to)/i.test(lower);

      let projectedAttended = currentAttended;
      let projectedTotal = currentTotal + count;
      if (!isMiss) projectedAttended += count;
      const projectedPct = (projectedAttended / projectedTotal) * 100;
      const safeBunks = Math.max(0, Math.floor((currentAttended - (targetPct / 100) * currentTotal) / (targetPct / 100)));

      let reply = "";
      if (isMiss) {
        reply = `If you miss ${count} class${count > 1 ? "es" : ""} of ${resolvedSubject.name}, your attendance changes from ${currentPct.toFixed(1)}% to ${projectedPct.toFixed(1)}% (${projectedAttended}/${projectedTotal} classes). `;
        if (projectedPct >= targetPct) {
          reply += `You remain above your ${targetPct}% target with ${Math.max(0, safeBunks - count)} safe leave${safeBunks - count !== 1 ? "s" : ""} remaining.`;
        } else {
          reply += `This drops you below your ${targetPct}% target. You will need to attend ${Math.ceil(((targetPct / 100) * projectedTotal - projectedAttended) / (1 - targetPct / 100))} consecutive classes to recover.`;
        }
      } else {
        reply = `If you attend the next ${count} class${count > 1 ? "es" : ""} of ${resolvedSubject.name}, your attendance rises from ${currentPct.toFixed(1)}% to ${projectedPct.toFixed(1)}% (${projectedAttended}/${projectedTotal} classes).`;
      }

      return {

        intent: "FORECAST_SIMULATION",
        reply,
        response: reply,
        citations: [],
        actions: [],
        requiresConfirmation: false,
        simulation: {
          subjectId: resolvedSubject.id,
          subjectName: resolvedSubject.name,
          skipCount: isMiss ? count : 0,
          currentAttended,
          currentTotal,
          projectedPercentage: Math.round(projectedPct * 10) / 10,
          targetPercentage: targetPct,
        },
      };
    }

    // 8. SHIFT_TIMETABLE
    if (/(swap|shift|move)\s+.*?(entire day|monday and|tuesday and|timetable)/i.test(lower) && !query.match(/lecture|class|slot/i)) {
      return {

        intent: "SHIFT_TIMETABLE",
        reply: "I cannot bulk-shift or swap entire days of the timetable at once. Please use the drag-and-drop Timetable UI for bulk changes, or ask me to move a specific subject's slot.",
        response: "I cannot bulk-shift or swap entire days of the timetable at once. Please use the drag-and-drop Timetable UI for bulk changes, or ask me to move a specific subject's slot.",
        citations: [],
        actions: [],
        requiresConfirmation: false,
      };
    }

    if (/(reschedule|move|shift|postpone)\s+.*?(lecture|class|slot|session|to\s+\d+|today|tomorrow|monday|tuesday|wednesday|thursday|friday)/i.test(lower)) {
      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      const activeSemId = context.activeSemesterId || "sem_active";
      const dayMatch = this.extractDayOfWeek(lower, localDate);
      const timeMatch = this.extractTime(lower);
      const reply = `I have scheduled a timetable shift for ${resolvedSubject.name} on ${dayMatch.dayName} to ${timeMatch.startTime} - ${timeMatch.endTime}. Please confirm to apply.`;
      const action = this.createAction(
        "SHIFT_TIMETABLE_SLOT",
        {
          semesterId: activeSemId,
          subjectId: resolvedSubject.id,
          dayOfWeek: dayMatch.dayIndex,
          newStartTime: timeMatch.startTime,
          newEndTime: timeMatch.endTime,
        },
        `timetable:${resolvedSubject.name} (${dayMatch.dayName})`,
        `Shift timetable slot for ${resolvedSubject.name} on ${dayMatch.dayName} to ${timeMatch.startTime} - ${timeMatch.endTime}`,
        `Destructive action: Shifts recurring weekly timetable slot for ${resolvedSubject.name}.`
      );
      return {

        intent: "SHIFT_TIMETABLE",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    // 9. MARK_ATTENDANCE
    if (/(update my|mark( my)?|set( my)?|record( my)?)\s+.*?(attendance|present|absent|medical|on duty|off|leave)/i.test(lower) || /(full day off|day off|not going|bunking)/i.test(lower)) {
      if (/(full day off|day off|holiday today)/i.test(lower)) {
        const dateStr = this.extractDate(lower, localDate);
        const reply = `I have staged an action to mark the full day off on ${dateStr}. Please confirm to proceed.`;
        const action = this.createAction("MARK_FULL_DAY_OFF", { date: dateStr }, `date:${dateStr}`, `Mark full day off on ${dateStr}`, `Destructive action: Marks all scheduled lectures on ${dateStr} as OFF.`);
        return {

          intent: "MARK_ATTENDANCE",
          reply,
          response: reply,
          citations: [],
          actions: [action],
          requiresConfirmation: true,
        };
      }

      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      let dateStr = this.extractDate(lower, localDate);
      {
        // A bare weekday ("mark me absent wednesday") means the most recent one on/before today.
        const rel = this.resolveRelativeDate(lower, localDate);
        const hasModifier = /\b(next|coming|upcoming|this|current|last|previous|prev)\b/.test(lower);
        if (rel.kind === "weekday" && !hasModifier) {
          const todayStr = this.resolveRelativeDate("today", localDate).dateStr;
          if (rel.dateStr > todayStr) {
            const [y, m, d] = rel.dateStr.split("-").map(Number);
            const back = new Date(Date.UTC(y, m - 1, d - 7));
            dateStr = `${back.getUTCFullYear()}-${String(back.getUTCMonth() + 1).padStart(2, "0")}-${String(back.getUTCDate()).padStart(2, "0")}`;
          }
        }
      }
      let status = "present";
      if (/\b(medical|sick)\b/i.test(lower)) status = "medical";
      else if (/\b(on duty|duty|od)\b/i.test(lower)) status = "od";
      else if (/\b(absent|missed|miss|not going|bunking)\b/i.test(lower)) status = "absent";
      else if (/\b(off|cancelled|canceled)\b/i.test(lower)) status = "off";

      const reply = `Marked attendance for ${resolvedSubject.name} as ${status.toUpperCase()} on ${dateStr}.`;
      const action = this.createAction(
        "MARK_ATTENDANCE",
        { subjectId: resolvedSubject.id, date: dateStr, status },
        `subject:${resolvedSubject.name}`,
        `Record attendance for ${resolvedSubject.name} as ${status.toUpperCase()} on ${dateStr}`,
        `Safe update: Logs status as ${status.toUpperCase()} for ${resolvedSubject.name}.`
      );
      return {

        intent: "MARK_ATTENDANCE",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: false,
      };
    }

    // 11. ADD_EXTRA_CLASS
    if (/(add|schedule|create)\s+.*?(makeup|extra|additional)\s+(class|lecture|lab|practical)/i.test(lower)) {
      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      const dateStr = this.extractDate(lower, localDate);
      const timeMatch = this.extractTime(lower);
      
      let startTime = timeMatch.startTime !== "00:00" ? timeMatch.startTime : "10:00";
      let endTime = timeMatch.endTime !== "00:00" ? timeMatch.endTime : "10:50"; // Default 50 mins
      
      if (/(lab|practical)/i.test(lower) && timeMatch.endTime === "00:00") {
         // Default 100 mins for lab
         let [h, m] = startTime.split(':').map(Number);
         m += 100;
         h += Math.floor(m / 60);
         m = m % 60;
         endTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      }

      const reply = `I've staged the addition of the makeup class for ${resolvedSubject.name} on ${dateStr} at ${startTime}. Please confirm.`;
      const action = this.createAction(
        "ADD_EXTRA_CLASS",
        { subjectId: resolvedSubject.id, date: dateStr, startTime, endTime, reason: "Makeup Class" },
        `subject:${resolvedSubject.name}`,
        `Add makeup class for ${resolvedSubject.name} on ${dateStr} from ${startTime} to ${endTime}`,
        `Destructive action: Adds a new class to your schedule.`
      );
      return {

        intent: "ADD_EXTRA_CLASS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }


    // 15. ADD_TIMETABLE_SLOT
    if (/(add|schedule|create)\s+.*?(slot|class|lecture)\s+.*?(on monday|on tuesday|on wednesday|on thursday|on friday)/i.test(lower)) {
      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      const dayMatch = this.extractDayOfWeek(lower, localDate);
      const timeMatch = this.extractTime(lower);
      
      let startTime = timeMatch.startTime !== "00:00" ? timeMatch.startTime : "10:00";
      let endTime = timeMatch.endTime !== "00:00" ? timeMatch.endTime : "10:50"; // Default 50 mins
      
      const reply = `I've staged the addition of a new ${resolvedSubject.name} slot on ${dayMatch.dayName} at ${startTime}. Please confirm.`;
      const action = this.createAction(
        "ADD_TIMETABLE_SLOT",
        { subjectId: resolvedSubject.id, dayOfWeek: dayMatch.dayIndex, startTime, endTime, slotType: "lecture" },
        `subject:${resolvedSubject.name}`,
        `Add slot for ${resolvedSubject.name} on ${dayMatch.dayName} at ${startTime}`,
        `Destructive action: Adds a new recurring weekly slot.`
      );
      return {

        intent: "ADD_TIMETABLE_SLOT",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }
    // 10. MODIFY_TARGET
    if (/(target|goal)\s+.*?(to\s+(\d+)%|(\d+)%)/i.test(lower) || /change (my )?target to (\d+)%/i.test(lower)) {
      const match = lower.match(/(\d+)\s*%/);
      const newTarget = match ? parseInt(match[1], 10) : 75;
      const action = this.createAction(
        "CHANGE_GLOBAL_TARGET",
        { target: newTarget },
        "global:target",
        `Change attendance target to ${newTarget}%`,
        `Destructive action: Modifies global attendance threshold to ${newTarget}%.`
      );
      const reply = `I have staged an update to change your attendance target to ${newTarget}%. Please confirm to apply.`;
      return {

        intent: "MODIFY_TARGET",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    // 11. MODIFY_SUBJECTS
    if (/(add subject|drop subject|remove subject|delete subject)/i.test(lower)) {
      const isRemove = /(drop|remove|delete)/i.test(lower);
      const resolvedSubject = this.resolveSubject(query, context.subjects || []);
      const actionType = isRemove ? "REMOVE_SUBJECT" : "ADD_SUBJECT";
      const actionPayload = isRemove
        ? { subjectId: resolvedSubject.id, subjectName: resolvedSubject.name }
        : { name: resolvedSubject.name, targetAttendance: 75 };
      const action = this.createAction(
        actionType,
        actionPayload,
        `subject:${resolvedSubject.name}`,
        `${isRemove ? "Remove" : "Add"} subject ${resolvedSubject.name}`,
        `Destructive action: ${isRemove ? "Deletes subject and all attendance records." : "Adds course to timetable."}`
      );
      const reply = `I have staged an action to ${isRemove ? "remove" : "add"} ${resolvedSubject.name}. Please confirm to proceed.`;
      return {

        intent: "MODIFY_SUBJECTS",
        reply,
        response: reply,
        citations: [],
        actions: [action],
        requiresConfirmation: true,
      };
    }

    // 12. POLICY_RAG
    if (/(policy|ordinance|regulation|75%|l grade|r grade|i grade|m grade|leave|medical|attendance rule|hostel|ragging|mess|curfew|exam)/i.test(lower)) {
      const bestOrd = this.searchOrdinance(query);
      const reply = `${bestOrd.summary}\n\nOfficial Citation: ${bestOrd.section} — "${bestOrd.title}"`;
      return {

        intent: "POLICY_RAG",
        reply,
        response: reply,
        citations: [bestOrd.section],
        actions: [],
        requiresConfirmation: false,
      };
    }

    // 13. APP_FAQ & Default
    const defaultReply = `I am AttendX AI Copilot, your academic assistant. I can help you monitor your attendance, simulate safe bunks, update timetable slots, send attendance reports, and answer IIIT Una academic ordinances. How can I help you today?`;
    return {

      intent: "APP_FAQ",
      reply: defaultReply,
      response: defaultReply,
      citations: [],
      actions: [],
      requiresConfirmation: false,
    };
  }

  private static findAssignmentByFuzzyTitle(targetTitle: string, assignments: any[] = []): any | undefined {
    const tLower = targetTitle.toLowerCase();
    const exact = assignments.find((a: any) => {
      const at = String(a.title || "").toLowerCase();
      return at === tLower || at.includes(tLower) || tLower.includes(at);
    });
    if (exact) return exact;

    const qTokens = tLower.match(/[a-z0-9]{2,}/g) || [];
    if (qTokens.length === 0) return undefined;

    let best: any;
    let bestScore = 0;
    for (const a of assignments) {
      const aTokens = String(a.title || "").toLowerCase().match(/[a-z0-9]{2,}/g) || [];
      let hits = 0;
      let score = 0;
      for (const qt of qTokens) {
        let bestTokScore = 0;
        for (const at of aTokens) {
          if (qt === at) {
            bestTokScore = Math.max(bestTokScore, 30);
          } else if (Math.min(qt.length, at.length) >= 4 && (qt[0] === at[0] || qt.length >= 6)) {
            const maxDist = Math.min(qt.length, at.length) >= 7 ? 2 : 1;
            const d = this.boundedEditDistance(qt, at, maxDist);
            if (d <= maxDist) bestTokScore = Math.max(bestTokScore, 24 - d * 8);
          }
        }
        if (bestTokScore > 0) {
          hits++;
          score += bestTokScore;
        }
      }
      if (hits > 0 && hits >= Math.ceil(qTokens.length * 0.5) && score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    return best;
  }

  /**
   * Search ordinance knowledge base using BM25 + bounded typo fallback token matching
   */
  public static searchOrdinance(query: string): { section: string; title: string; summary: string } {
    const qTokens = this.normalizeVoiceQuery(query)
      .toLowerCase()
      .replace(/[^\w\s%]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && w.length <= 1000);

    let bestScore = -1;
    let bestRecord = this.ordinances[0] || EMBEDDED_ORDINANCES[0];

    for (const ord of this.ordinances) {
      let score = 0;
      const title = ord.title.toLowerCase();
      const text = ord.text.toLowerCase();
      const keywords = (ord.keywords || []).map((k) => k.toLowerCase());
      const keywordWords = keywords.flatMap((k) => k.match(/[a-z0-9]{4,}/g) || []);

      for (const t of qTokens) {
        if (t.length > 1000) continue;
        let matchedExact = false;
        if (keywords.some((k) => k.includes(t))) {
          score += 6;
          matchedExact = true;
        }
        if (title.includes(t)) {
          score += 4;
          matchedExact = true;
        }
        try {
          const escapedToken = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const matches = (text.match(new RegExp("\\b" + escapedToken + "\\b", "g")) || []).length;
          if (matches > 0) matchedExact = true;
          score += Math.min(matches, 5);
        } catch {
          // Guard against regex pattern overflow or syntax errors
        }
        if (!matchedExact && /^[a-z]{5,}$/.test(t)) {
          for (const kw of keywordWords) {
            if (this.boundedEditDistance(t, kw, 1) <= 1) {
              score += 4;
              break;
            }
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestRecord = ord;
      }
    }

    // Extract key sentences matching query tokens for direct answers
    const sentences = bestRecord.text.split("\n").filter((s) => s.trim().length > 0);
    const relevant = sentences.slice(0, 3).join(" ");

    return {

      section: bestRecord.section,
      title: bestRecord.title,
      summary: relevant,
    };
  }

  /**
   * Resolve enrolled subject by fuzzy matching and alias lookup, returning whether an explicit match succeeded.
   */
  public static resolveSubjectWithStatus(
    query: string,
    subjects: SubjectContext[] = []
  ): { id: string; name: string; target: number; attended: number; total: number; matched: boolean } {
    const lower = query.toLowerCase();
    const aliasMap: Record<string, string> = {
      dbms: "Database Management Systems",
      os: "Operating Systems",
      cn: "Computer Networks",
      dc: "Data Communication",
      math: "Mathematics",
      mathematics: "Mathematics",
      algo: "Algorithms",
      algorithms: "Algorithms",
      daa: "Design and Analysis of Algorithms",
      toc: "Theory of Computation",
      coa: "Computer Organization and Architecture",
      se: "Software Engineering",
      ai: "Artificial Intelligence",
      ml: "Machine Learning",
      physics: "Physics",
    };

    const wantsLab = /\b(lab|practical|demo)\b/i.test(lower);
    let bestSub: SubjectContext | null = null;
    let bestScore = 0;

    for (const sub of subjects) {
      const nameLower = (sub.name || "").toLowerCase();
      const codeLower = (sub.code || "").toLowerCase();
      let score = 0;

      if (nameLower && lower.includes(nameLower)) score += 100 + nameLower.length;
      if (codeLower && codeLower.length >= 2 && new RegExp(`\\b${codeLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower)) {
        score += 90 + codeLower.length;
      }

      for (const [alias, fullName] of Object.entries(aliasMap)) {
        if (new RegExp(`\\b${alias}\\b`, "i").test(lower)) {
          if (nameLower.includes(alias) || nameLower.includes(fullName.toLowerCase())) {
            score += alias.length * 10;
          }
        }
      }

      if (score > 0 && wantsLab && /\b(lab|practical)\b/i.test(nameLower)) score += 40;
      else if (score > 0 && !wantsLab && /\b(lab|practical)\b/i.test(nameLower)) score -= 10;

      if (score > bestScore) {
        bestScore = score;
        bestSub = sub;
      }
    }

    if (bestSub && bestScore > 0) {
      return {
        id: bestSub.id,
        name: bestSub.name,
        target: bestSub.target || 75,
        attended: bestSub.attended || 0,
        total: bestSub.total || 0,
        matched: true,
      };
    }

    // Do not fabricate fake enrolled subjects (sub_<alias>) for un-enrolled courses

    // Stage 2: Bounded fuzzy subject fallback when exact/code/alias matching yields 0
    const qTokens = (lower.match(/[a-z]{4,}/g) || []).filter((t) => !this.ENTITY_FUZZY_STOP_WORDS.has(t));
    if (qTokens.length > 0 && subjects.length > 0) {
      for (const sub of subjects) {
        const nameLower = (sub.name || "").toLowerCase();
        const subWords = (nameLower.match(/[a-z]{4,}/g) || []).filter(
          (w) => !["lab", "practical", "laboratory", "and", "for", "the"].includes(w)
        );
        let score = 0;

        for (const qt of qTokens) {
          for (const sw of subWords) {
            const minLen = Math.min(qt.length, sw.length);
            if (minLen <= 4 && qt[0] !== sw[0]) continue;
            const maxDist = minLen >= 6 && qt[0] === sw[0] ? 2 : 1;
            const dist = this.boundedEditDistance(qt, sw, maxDist);
            if (dist <= maxDist) {
              score += Math.max(15, sw.length * 10 - dist * 18);
            }
          }
          for (const [alias, fullName] of Object.entries(aliasMap)) {
            if (alias.length < 4 || qt[0] !== alias[0]) continue;
            const maxDist = alias.length >= 7 ? 2 : 1;
            const dist = this.boundedEditDistance(qt, alias, maxDist);
            if (dist <= maxDist && (nameLower.includes(alias) || nameLower.includes(fullName.toLowerCase()))) {
              score += Math.max(15, alias.length * 10 - dist * 15);
            }
          }
        }

        if (score > 0 && wantsLab && /\b(lab|practical)\b/i.test(nameLower)) score += 40;
        else if (score > 0 && !wantsLab && /\b(lab|practical)\b/i.test(nameLower)) score -= 10;

        if (score > bestScore) {
          bestScore = score;
          bestSub = sub;
        }
      }

      if (bestSub && bestScore > 0) {
        return {
          id: bestSub.id,
          name: bestSub.name,
          target: bestSub.target || 75,
          attended: bestSub.attended || 0,
          total: bestSub.total || 0,
          matched: true,
        };
      }
    }

    if (subjects && subjects.length > 0) {
      const first = subjects[0];
      return {
        id: first.id,
        name: first.name,
        target: first.target || 75,
        attended: first.attended || 0,
        total: first.total || 0,
        matched: false,
      };
    }

    return {
      id: "unknown_subject",
      name: "Enrolled Course",
      target: 75,
      attended: 20,
      total: 25,
      matched: false,
    };
  }

  /**
   * Resolve enrolled subject by fuzzy matching and alias lookup
   */
  public static resolveSubject(query: string, subjects: SubjectContext[] = []): { id: string; name: string; target: number; attended: number; total: number } {
    const res = this.resolveSubjectWithStatus(query, subjects);
    return { id: res.id, name: res.name, target: res.target, attended: res.attended, total: res.total };
  }

  public static extractSubject = CustomMlCopilotService.resolveSubject;

  /**
   * Convert the client's `localTime` string into a "wall-clock" Date: a Date whose UTC fields
   * (getUTCFullYear/getUTCDate/getUTCHours...) equal the user's local calendar fields.
   * This keeps "today / tomorrow / next Wednesday" correct no matter which timezone the server runs in
   * (e.g. 12:30 AM IST is still the previous day on a UTC server).
   */
  public static toWallClock(localTime?: string | Date): Date {
    const instant = localTime ? new Date(localTime as any) : new Date();
    if (isNaN(instant.getTime())) return this.toWallClock();
    let offsetMin: number | null = null;
    if (typeof localTime === "string") {
      const m = localTime.match(/GMT([+-])(\d{2}):?(\d{2})/i) || localTime.match(/([+-])(\d{2}):?(\d{2})\s*$/);
      if (m) offsetMin = (m[1] === "-" ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
      else if (/Z\s*$/i.test(localTime)) offsetMin = 0;
    }
    if (offsetMin === null) offsetMin = -instant.getTimezoneOffset();
    return new Date(instant.getTime() + offsetMin * 60000);
  }

  /**
   * Resolve relative / absolute date phrases against a wall-clock "now".
   * Supports: today, tonight, tomorrow, yesterday, day after tomorrow, day before yesterday,
   * in N days/weeks, N days/weeks ago, this/current/next/last/previous <weekday>,
   * <weekday> next/last/this week, next week, last week, "27 oct", "oct 27th", YYYY-MM-DD,
   * and a bare <weekday> (nearest upcoming, today counts).
   * Week semantics are Monday-Sunday calendar weeks: "next Wednesday" = Wednesday of next week,
   * "last Wednesday" = Wednesday of last week, "this/current Wednesday" = Wednesday of this week.
   */
  public static resolveRelativeDate(
    lower: string,
    wall: Date = new Date(),
    weekdayFirst = false
  ): { dateStr: string; dayIndex: number; dayName: string; friendly: string; matched: boolean; kind: string } {
    const pad = (n: number) => String(n).padStart(2, "0");
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const base = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()));
    const shift = (days: number) => {
      const x = new Date(base.getTime());
      x.setUTCDate(x.getUTCDate() + days);
      return x;
    };
    const todayIdx = (base.getUTCDay() + 6) % 7;
    const wd = "(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri)";
    const dayIdxOf = (w: string): number => ({ mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 } as Record<string, number>)[w.slice(0, 3)];
    const numWords: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
    const toNum = (s: string) => (/^\d+$/.test(s) ? parseInt(s, 10) : numWords[s] ?? 1);
    const monthRe = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";
    const monthIdxOf = (m: string): number => ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m.slice(0, 3));

    let result: Date | null = null;
    let kind = "none";

    const iso = lower.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
    if (iso) {
      result = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
      kind = "iso";
    }
    if (!result) {
      const dm = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monthRe}\\b`));
      const md = lower.match(new RegExp(`\\b${monthRe}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`));
      if (dm) {
        result = new Date(Date.UTC(base.getUTCFullYear(), monthIdxOf(dm[2]), +dm[1]));
        kind = "monthday";
      } else if (md) {
        result = new Date(Date.UTC(base.getUTCFullYear(), monthIdxOf(md[1]), +md[2]));
        kind = "monthday";
      }
    }
    if (!result && /\b(day after tomorrow|overmorrow|parso)\b/.test(lower)) { result = shift(2); kind = "relative"; }
    if (!result && /\bday before yesterday\b/.test(lower)) { result = shift(-2); kind = "relative"; }
    if (!result) {
      const inN = lower.match(/\bin\s+(\d+|an?|one|two|three|four|five|six|seven|ten)\s+(day|days|week|weeks)\b/);
      const agoN = lower.match(/\b(\d+|an?|one|two|three|four|five|six|seven|ten)\s+(day|days|week|weeks)\s+ago\b/);
      if (inN) { result = shift(toNum(inN[1]) * (inN[2].startsWith("week") ? 7 : 1)); kind = "relative"; }
      else if (agoN) { result = shift(-toNum(agoN[1]) * (agoN[2].startsWith("week") ? 7 : 1)); kind = "relative"; }
    }

    const weekdayModifier = (): Date | null => {
      const m1 = lower.match(new RegExp(`\\b(next|last|previous|prev|this|current|coming|upcoming)\\s+(?:week(?:'s)?\\s+)?${wd}\\b`));
      const m2 = lower.match(new RegExp(`\\b${wd}\\s+(?:of\\s+)?(next|last|previous|this|current)\\s+week\\b`));
      let mod: string | null = null;
      let idx = -1;
      if (m1) { mod = m1[1]; idx = dayIdxOf(m1[2]); }
      else if (m2) { mod = m2[2]; idx = dayIdxOf(m2[1]); }
      if (!mod || idx < 0) return null;
      if (mod === "coming" || mod === "upcoming") return shift(((idx - todayIdx + 7) % 7) || 7);
      const weekOffset = mod === "next" ? 1 : /^(last|previous|prev)$/.test(mod) ? -1 : 0;
      return shift(-todayIdx + weekOffset * 7 + idx);
    };
    const bareWeekday = (): Date | null => {
      const m = lower.match(new RegExp(`\\b${wd}\\b`));
      if (!m) return null;
      return shift((dayIdxOf(m[1]) - todayIdx + 7) % 7);
    };

    if (!result) {
      const r = weekdayModifier();
      if (r) { result = r; kind = "weekday"; }
    }
    if (!result && weekdayFirst) {
      const r = bareWeekday();
      if (r) { result = r; kind = "weekday"; }
    }
    if (!result) {
      if (/\b(tomorrow|tmrw|tmr|tomorow)\b/.test(lower)) { result = shift(1); kind = "relative"; }
      else if (/\b(yesterday|yday)\b/.test(lower)) { result = shift(-1); kind = "relative"; }
      else if (/\b(today|tonight|aaj)\b/.test(lower)) { result = shift(0); kind = "relative"; }
    }
    if (!result) {
      const r = bareWeekday();
      if (r) { result = r; kind = "weekday"; }
    }
    if (!result) {
      if (/\bnext week\b/.test(lower)) { result = shift(7); kind = "week"; }
      else if (/\b(last|previous) week\b/.test(lower)) { result = shift(-7); kind = "week"; }
    }

    const matched = result !== null;
    const finalDate = result || base;
    const dayIndex = (finalDate.getUTCDay() + 6) % 7;
    return {
      dateStr: `${finalDate.getUTCFullYear()}-${pad(finalDate.getUTCMonth() + 1)}-${pad(finalDate.getUTCDate())}`,
      dayIndex,
      dayName: dayNames[dayIndex],
      friendly: `${dayNames[dayIndex]}, ${finalDate.getUTCDate()} ${monthShort[finalDate.getUTCMonth()]} ${finalDate.getUTCFullYear()}`,
      matched,
      kind,
    };
  }

  /**
   * Parse a clock time such as "9am", "9:30 pm", "18:45", "at 7", "noon", "midnight".
   */
  public static parseClockTime(lower: string): { hour: number; minute: number } | null {
    if (/\bnoon\b/.test(lower)) return { hour: 12, minute: 0 };
    if (/\bmidnight\b/.test(lower)) return { hour: 0, minute: 0 };
    const withMin = lower.match(/\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/);
    const withMeridiem = lower.match(/\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/);
    const bareAt = lower.match(/\bat\s+(\d{1,2})\b(?!\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|%|st|nd|rd|th))/);
    let h: number;
    let m = 0;
    let mer: string | undefined;
    if (withMin) { h = +withMin[1]; m = +withMin[2]; mer = withMin[3]; }
    else if (withMeridiem) { h = +withMeridiem[1]; mer = withMeridiem[2]; }
    else if (bareAt) { h = +bareAt[1]; }
    else return null;
    if (mer) {
      const isPm = mer.toLowerCase().startsWith("p");
      if (isPm && h < 12) h += 12;
      if (!isPm && h === 12) h = 0;
    }
    if (h > 23 || m > 59) return null;
    return { hour: h, minute: m };
  }

  /**
   * Parse "in 5 minutes", "in 2 hours", "after 30 mins" into minutes from now.
   */
  public static parseOffsetMinutes(lower: string): number | null {
    const numWords: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
    const m = lower.match(/\b(?:in|after)\s+(\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty)\s*(minutes?|mins?|hours?|hrs?)\b/);
    if (!m) return null;
    const n = /^\d+$/.test(m[1]) ? parseInt(m[1], 10) : numWords[m[1]];
    return m[2].startsWith("h") ? n * 60 : n;
  }

  /**
   * Detects a recurring summary schedule inside a report request.
   * Returns null when the user gave no time/day (so nothing in Settings is changed behind their back).
   * Maps to the client's existing SAFE actions: CHANGE_REMINDER_FREQUENCY + CHANGE_SUMMARY_TIME + NAVIGATE.
   */
  public static parseReportSchedule(
    lower: string,
    wall: Date
  ): null | {
    frequency: "Daily" | "Weekly" | "Monthly";
    subValue?: string;
    time?: string;
    actions: ActionPayload[];
    reply: string;
  } {
    let frequency: "Daily" | "Weekly" | "Monthly" | null = null;
    if (/\b(monthly|month)\b/.test(lower) && !/\b(last|previous|past|this)\s+month\b/.test(lower)) frequency = "Monthly";
    else if (/\b(daily|every\s*day|each\s*day)\b/.test(lower)) frequency = "Daily";
    else if (/\b(weekly|week)\b/.test(lower) && !/\b(last|previous|past|this)\s+week\b/.test(lower)) frequency = "Weekly";
    if (!frequency) return null;

    const offset = this.parseOffsetMinutes(lower);
    const clock = this.parseClockTime(lower);
    const rel = this.resolveRelativeDate(lower, wall, true);
    const everyDay = lower.match(/\bevery\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
    const domMatch = frequency === "Monthly" ? lower.match(/\b([0-3]?\d)(?:st|nd|rd|th)\b/) : null;
    const hasDateSpec = (rel.matched && rel.kind !== "week") || (domMatch !== null && +domMatch[1] >= 1 && +domMatch[1] <= 31);
    if (offset === null && !clock && !hasDateSpec && !everyDay) return null;

    const pad = (n: number) => String(n).padStart(2, "0");
    const dayAbbr = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const to12hLabel = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
    };

    // Only a clock time was given (no day/date/offset): change the time, leave the saved day alone.
    if (offset === null && !hasDateSpec && !everyDay && clock) {
      const onlyTime = `${pad(clock.hour)}:${pad(clock.minute)}`;
      const timeActions: ActionPayload[] = [
        this.createAction(
          "CHANGE_SUMMARY_TIME",
          { time: onlyTime, bracket: frequency },
          "settings:summary-time",
          `Set ${frequency.toLowerCase()} summary time to ${to12hLabel(onlyTime)}`,
          "Safe action: Updates your summary time."
        ),
        this.createAction("NAVIGATE", { path: "/settings" }, "route:/settings", "Open Settings", "Safe navigation action: opens Settings."),
      ];
      const timeReply = `Done. Your ${frequency.toLowerCase()} attendance summary time is now **${to12hLabel(onlyTime)}**${
        frequency === "Daily"
          ? ""
          : frequency === "Monthly"
            ? " (the day of the month is unchanged; tell me one like \"on the 15th\" to change it)"
            : " (the day is unchanged; tell me a day like \"every Friday\" to change it)"
      }. Opening Settings so you can check it.`;
      return { frequency, time: onlyTime, actions: timeActions, reply: timeReply };
    }

    let target: Date; // wall-clock Date (UTC fields = local fields)
    let timeStr: string | undefined;
    if (offset !== null) {
      target = new Date(wall.getTime() + offset * 60000);
      timeStr = `${pad(target.getUTCHours())}:${pad(target.getUTCMinutes())}`;
    } else {
      const dayPart = everyDay ? this.resolveRelativeDate(everyDay[0], wall, true) : rel;
      let [yy, mm, dd] = dayPart.dateStr.split("-").map(Number);
      if (domMatch && !rel.matched) {
        // "on the 15th" for a monthly schedule: day-of-month only
        yy = wall.getUTCFullYear();
        mm = wall.getUTCMonth() + 1;
        dd = +domMatch[1];
      }
      target = new Date(Date.UTC(yy, mm - 1, dd, clock ? clock.hour : 0, clock ? clock.minute : 0));
      if (clock) timeStr = `${pad(clock.hour)}:${pad(clock.minute)}`;
    }

    const targetDayIdx = (target.getUTCDay() + 6) % 7;
    const to12h = (hhmm: string) => {
      const [h, m] = hhmm.split(":").map(Number);
      const suffix = h >= 12 ? "PM" : "AM";
      return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${suffix}`;
    };
    const ordinal = (n: number) => {
      const s = ["th", "st", "nd", "rd"];
      const v = n % 100;
      return n + (s[(v - 20) % 10] || s[v] || s[0]);
    };
    const dateLabel = `${dayNames[targetDayIdx]}, ${target.getUTCDate()} ${monthShort[target.getUTCMonth()]} ${target.getUTCFullYear()}`;

    let subValue: string | undefined;
    let cadence: string;
    if (frequency === "Weekly") {
      subValue = dayAbbr[target.getUTCDay()];
      cadence = `every ${dayNames[targetDayIdx]}`;
    } else if (frequency === "Monthly") {
      subValue = String(target.getUTCDate());
      cadence = `on the ${ordinal(target.getUTCDate())} of every month`;
    } else {
      cadence = "every day";
    }

    const actions: ActionPayload[] = [
      this.createAction(
        "CHANGE_REMINDER_FREQUENCY",
        { frequency, ...(subValue ? { subValue } : {}) },
        "settings:reminder-frequency",
        `Set ${frequency.toLowerCase()} summary${subValue ? ` (${subValue})` : ""}`,
        "Safe action: Updates your summary frequency."
      ),
    ];
    if (timeStr) {
      actions.push(
        this.createAction(
          "CHANGE_SUMMARY_TIME",
          { time: timeStr, bracket: frequency },
          "settings:summary-time",
          `Set ${frequency.toLowerCase()} summary time to ${to12h(timeStr)}`,
          "Safe action: Updates your summary time."
        )
      );
    }
    actions.push(this.createAction("NAVIGATE", { path: "/settings" }, "route:/settings", "Open Settings", "Safe navigation action: opens Settings."));

    const whenText =
      frequency === "Monthly"
        ? timeStr
          ? `**the ${ordinal(target.getUTCDate())} of every month at ${to12h(timeStr)}**`
          : `**the ${ordinal(target.getUTCDate())} of every month**`
        : timeStr
          ? `**${dateLabel} at ${to12h(timeStr)}**`
          : `**${dateLabel}**`;
    const reply =
      frequency === "Monthly"
        ? `Done. Your monthly attendance summary is now scheduled for ${whenText}${timeStr ? "" : " at your saved summary time"}. Opening Settings so you can check it.`
        : `Done. Your ${frequency.toLowerCase()} attendance summary is now scheduled for ${whenText}, repeating ${cadence}${
            timeStr ? "" : " at your saved summary time"
          }. Opening Settings so you can check it.`;

    return { frequency, subValue, time: timeStr, actions, reply };
  }

  /**
   * Builds a deterministic date lookup table for the LLM so relative phrases are never guessed.
   */
  public static buildDateReferenceBlock(query: string, localTime?: string): string {
    const wall = this.toWallClock(localTime);
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const at = (phrase: string) => this.resolveRelativeDate(phrase, wall);
    const fmt = (r: { dateStr: string; dayName: string }) => `${r.dateStr} (${r.dayName})`;
    const lines: string[] = [
      "[DATE REFERENCE - authoritative, resolve every relative date from this table, never guess]",
      `Today: ${fmt(at("today"))}`,
      `Tomorrow: ${fmt(at("tomorrow"))}`,
      `Yesterday: ${fmt(at("yesterday"))}`,
      `Day after tomorrow: ${fmt(at("day after tomorrow"))}`,
      `Day before yesterday: ${fmt(at("day before yesterday"))}`,
      `Next week (same weekday): ${fmt(at("next week"))}`,
      `Last week (same weekday): ${fmt(at("last week"))}`,
    ];
    for (const d of dayNames) {
      const n = d.toLowerCase();
      const upcoming = at(n);
      const past = at(`this ${n}`);
      lines.push(`${d}: this week=${past.dateStr}, last week=${at(`last ${n}`).dateStr}, next week=${at(`next ${n}`).dateStr}, nearest upcoming (today counts)=${upcoming.dateStr}`);
    }
    lines.push("Week = Monday-Sunday. 'this/current <day>' = this week's; 'next <day>' = next week's; 'last/previous <day>' = last week's; 'coming/upcoming <day>' = this week's if that day is still ahead, or next week's if today is that day or already past it.");
    lines.push("A bare weekday with no modifier for marking/removing attendance = the most recent occurrence on or before today.");
    const resolved = this.resolveRelativeDate(query.toLowerCase(), wall, true);
    if (resolved.matched) {
      lines.push(`Date phrase detected in the user's message resolves to: ${resolved.dateStr} (${resolved.friendly})`);
    }
    const offset = this.parseOffsetMinutes(query.toLowerCase());
    if (offset !== null) {
      const t = new Date(wall.getTime() + offset * 60000);
      const pad = (n: number) => String(n).padStart(2, "0");
      lines.push(`"in ${offset} minutes" resolves to: ${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())} (local time)`);
    }
    return lines.join("\n");
  }

  /**
   * Extract target date (YYYY-MM-DD). `localDate` must be a wall-clock Date from toWallClock().
   */
  public static extractDate(lower: string, localDate: Date = this.toWallClock()): string {
    return this.resolveRelativeDate(lower, localDate).dateStr;
  }

  /**
   * Extract day of week index (0=Mon ... 6=Sun)
   */
  public static extractDayOfWeek(lower: string, localDate: Date = this.toWallClock()): { dayIndex: number; dayName: string } {
    // weekdayFirst: for recurring slots an explicit weekday name wins over "today/tomorrow"
    const r = this.resolveRelativeDate(lower, localDate, true);
    return { dayIndex: r.dayIndex, dayName: r.dayName };
  }

  /**
   * Extract start and end time from query
   */
  public static extractTime(lower: string): { startTime: string; endTime: string } {
    const timeMatch = lower.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    let startHour = 10;
    let startMin = 0;

    if (timeMatch) {
      let h = parseInt(timeMatch[1], 10);
      const m = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const meridiem = timeMatch[3]?.toLowerCase();

      if (meridiem === "pm" && h < 12) h += 12;
      if (meridiem === "am" && h === 12) h = 0;
      startHour = h;
      startMin = m;
    }

    const pad = (n: number) => String(n).padStart(2, "0");
    const startTime = `${pad(startHour)}:${pad(startMin)}`;

    let endHour = startHour;
    let endMin = startMin + 50;
    if (endMin >= 60) {
      endHour = (endHour + 1) % 24;
      endMin -= 60;
    }
    const endTime = `${pad(endHour)}:${pad(endMin)}`;

    return {
 startTime, endTime };
  }
}


