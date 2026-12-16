import type {
  CohortInput,
  CourseDoctorInput,
  CourseInput,
  CourseTargetInput,
  RoomInput,
  SchedulerInput,
  SplitMode,
  StaffInput,
  TimetableSettingsInput,
} from '../src/lib/scheduler/index.ts';

export interface SeedDepartment {
  id: number;
  code: 'IT' | 'CS' | 'SE' | 'MIS' | 'AIS' | 'LIS';
  name_en: string;
  name_ar: string;
}

export interface SeedBatch {
  entry_year: number;
  name: string;
  current_semester: number;
}

export interface SeedDataset {
  departments: SeedDepartment[];
  batches: SeedBatch[];
  settings: TimetableSettingsInput;
  rooms: RoomInput[];
  staff: Array<StaffInput & { email: string }>;
  cohorts: CohortInput[];
  courses: CourseInput[];
  courseTargets: CourseTargetInput[];
  courseDoctors: CourseDoctorInput[];
}

export const SEED_DEPARTMENTS: SeedDepartment[] = [
  { id: 1, code: 'IT', name_en: 'Information Technology', name_ar: 'تقنية المعلومات' },
  { id: 2, code: 'CS', name_en: 'Computer Science', name_ar: 'علوم الحاسوب' },
  { id: 3, code: 'SE', name_en: 'Software Engineering', name_ar: 'هندسة البرمجيات' },
  { id: 4, code: 'MIS', name_en: 'Management Information Systems', name_ar: 'نظم المعلومات الإدارية' },
  { id: 5, code: 'AIS', name_en: 'Accounting Information Systems', name_ar: 'نظم المعلومات المحاسبية' },
  { id: 6, code: 'LIS', name_en: 'Library & Information Systems', name_ar: 'نظم المعلومات المكتبية والمكتبات' },
];

// Explicit 60 cohort student counts (~2/3 shrinkage from Sem 1 -> Sem 10)
export const COHORT_COUNTS: Record<SeedDepartment['code'], number[]> = {
  IT:  [54, 52, 50, 48, 46, 44, 42, 40, 38, 36],
  CS:  [50, 48, 46, 44, 43, 41, 39, 37, 35, 33],
  MIS: [48, 46, 44, 42, 41, 39, 37, 35, 34, 32],
  AIS: [44, 42, 40, 39, 37, 36, 34, 32, 31, 29],
  SE:  [40, 39, 37, 36, 34, 33, 31, 30, 28, 27],
  LIS: [38, 37, 35, 34, 32, 31, 29, 28, 26, 25],
};

const TARGET_ACTIVE_DAYS = [5, 5, 4, 4, 4, 3, 3, 3, 3, 2];

const ALL_WORKING_DAYS = [0, 1, 2, 3, 4]; // Sun..Thu

function fullAvailability(roomId: number) {
  return ALL_WORKING_DAYS.map((d) => ({
    room_id: roomId,
    day_of_week: d,
    start_time: '08:00',
    end_time: '17:00',
  }));
}

interface CourseSpec {
  code: string;
  name: string;
  name_ar: string;
  credit_hours: number;
  semester: number;
  depts: Array<SeedDepartment['code']>;
  lab?: number;
  practice?: number;
}

const COURSE_SPECS: CourseSpec[] = [
  // ==================== SEMESTER 1 (6 courses/cohort; labs: IT/CS/SE=2, MIS/AIS/LIS=1-2) ====================
  { code: 'UNI101', name: 'Technical English I', name_ar: 'اللغة الإنجليزية التقنية 1', credit_hours: 2, semester: 1, depts: ['IT','CS','SE','MIS','AIS','LIS'] },
  { code: 'UNI102', name: 'Arabic Language & Communication', name_ar: 'اللغة العربية ومهارات التواصل', credit_hours: 2, semester: 1, depts: ['IT','CS','SE','MIS','AIS','LIS'] },
  { code: 'CS101',  name: 'Introduction to Programming', name_ar: 'مقدمة في البرمجة', credit_hours: 3, semester: 1, depts: ['IT','CS','SE'], lab: 1, practice: 1 },
  { code: 'MTH101', name: 'Calculus I', name_ar: 'التفاضل والتكامل 1', credit_hours: 3, semester: 1, depts: ['IT','CS','SE'], practice: 1 },
  { code: 'IT101',  name: 'Computer Fundamentals & OS Basics', name_ar: 'أساسيات الحاسوب ونظم التشغيل', credit_hours: 3, semester: 1, depts: ['IT','CS','SE'], lab: 1 },
  { code: 'CS102',  name: 'Discrete Structures I', name_ar: 'الهياكل المتقطعة 1', credit_hours: 3, semester: 1, depts: ['IT','CS','SE'] },
  { code: 'IS101',  name: 'Principles of Information Systems', name_ar: 'مبادئ نظم المعلومات', credit_hours: 3, semester: 1, depts: ['MIS','AIS','LIS'], lab: 1 },
  { code: 'ACC101', name: 'Financial Accounting I', name_ar: 'المحاسبة المالية 1', credit_hours: 3, semester: 1, depts: ['MIS','AIS','LIS'], practice: 1 },
  { code: 'MGT101', name: 'Principles of Management', name_ar: 'مبادئ الإدارة', credit_hours: 3, semester: 1, depts: ['MIS','AIS','LIS'] },
  { code: 'IS102',  name: 'Office Productivity & Spreadsheets', name_ar: 'تطبيقات الحاسوب المكتبية', credit_hours: 3, semester: 1, depts: ['MIS','LIS'], lab: 1 },
  { code: 'AIS101', name: 'Business Mathematics', name_ar: 'رياضيات الأعمال', credit_hours: 3, semester: 1, depts: ['AIS'], practice: 1 },

  // ==================== SEMESTER 2 (6 courses/cohort) ====================
  { code: 'UNI103', name: 'Technical English II', name_ar: 'اللغة الإنجليزية التقنية 2', credit_hours: 2, semester: 2, depts: ['IT','CS','SE','MIS','AIS','LIS'] },
  { code: 'UNI104', name: 'Islamic Culture & Ethics', name_ar: 'الثقافة الإسلامية والأخلاقيات', credit_hours: 2, semester: 2, depts: ['IT','CS','SE','MIS','AIS','LIS'] },
  { code: 'CS103',  name: 'Object-Oriented Programming', name_ar: 'البرمجة كائنية التوجه', credit_hours: 3, semester: 2, depts: ['IT','CS','SE'], lab: 1, practice: 1 },
  { code: 'MTH102', name: 'Linear Algebra', name_ar: 'الجبر الخطي', credit_hours: 3, semester: 2, depts: ['IT','CS','SE'], practice: 1 },
  { code: 'IT102',  name: 'Digital Logic Design', name_ar: 'تصميم المنطق الرقمي', credit_hours: 3, semester: 2, depts: ['IT','CS','SE'], lab: 1 },
  { code: 'SE101',  name: 'Introduction to Software Engineering', name_ar: 'مقدمة في هندسة البرمجيات', credit_hours: 3, semester: 2, depts: ['IT','CS','SE'] },
  { code: 'IS103',  name: 'Database Concepts for IS', name_ar: 'مفاهيم قواعد البيانات لنظم المعلومات', credit_hours: 3, semester: 2, depts: ['MIS','AIS','LIS'], lab: 1 },
  { code: 'ACC102', name: 'Financial Accounting II', name_ar: 'المحاسبة المالية 2', credit_hours: 3, semester: 2, depts: ['MIS','AIS'], practice: 1 },
  { code: 'LIS101', name: 'Foundations of Library Science', name_ar: 'أسس علم المكتبات والمعلومات', credit_hours: 3, semester: 2, depts: ['LIS'], lab: 1 },
  { code: 'MGT102', name: 'Organizational Behavior', name_ar: 'السلوك التنظيمي', credit_hours: 3, semester: 2, depts: ['MIS','AIS','LIS'] },
  { code: 'IS104',  name: 'Business Statistics', name_ar: 'الإحصاء التطبيقي للأعمال', credit_hours: 3, semester: 2, depts: ['MIS','AIS','LIS'], practice: 1 },

  // ==================== SEMESTER 3 (5-6 courses/cohort; avg 1.5 labs) ====================
  { code: 'CS201',  name: 'Data Structures & Algorithms', name_ar: 'تراكيب البيانات والخوارزميات', credit_hours: 4, semester: 3, depts: ['IT','CS','SE'], lab: 1, practice: 1 },
  { code: 'CS202',  name: 'Computer Organization & Architecture', name_ar: 'تنظيم ومعمارية الحاسوب', credit_hours: 3, semester: 3, depts: ['IT','CS','SE'] },
  { code: 'MTH201', name: 'Probability & Statistics', name_ar: 'الاحتمالات والإحصاء', credit_hours: 3, semester: 3, depts: ['IT','CS','SE'], practice: 1 },
  { code: 'IT201',  name: 'Web Development Fundamentals', name_ar: 'أساسيات تطوير الويب', credit_hours: 3, semester: 3, depts: ['IT','SE'], lab: 1 },
  { code: 'CS203',  name: 'Discrete Mathematics II', name_ar: 'الرياضيات المتقطعة 2', credit_hours: 3, semester: 3, depts: ['CS'], practice: 1 },
  { code: 'SE201',  name: 'Requirements Engineering', name_ar: 'هندسة المتطلبات', credit_hours: 3, semester: 3, depts: ['SE'] },
  { code: 'IT202',  name: 'IT Infrastructure Basics', name_ar: 'أساسيات البنية التحتية لتقنية المعلومات', credit_hours: 3, semester: 3, depts: ['IT'] },
  { code: 'CS204',  name: 'Unix & Shell Programming', name_ar: 'برمجة يونكس والأنظمة', credit_hours: 3, semester: 3, depts: ['CS'], lab: 1 },
  { code: 'IS201',  name: 'Systems Analysis & Design I', name_ar: 'تحليل وتصميم النظم 1', credit_hours: 3, semester: 3, depts: ['MIS','AIS','LIS'], practice: 1 },
  { code: 'IS202',  name: 'SQL & Relational Databases', name_ar: 'قواعد البيانات العلائقية ولغة SQL', credit_hours: 3, semester: 3, depts: ['MIS','AIS','LIS'], lab: 1 },
  { code: 'AIS201', name: 'Cost Accounting', name_ar: 'محاسبة التكاليف', credit_hours: 3, semester: 3, depts: ['AIS'], practice: 1 },
  { code: 'MIS201', name: 'Operations Management', name_ar: 'إدارة العمليات', credit_hours: 3, semester: 3, depts: ['MIS'] },
  { code: 'LIS201', name: 'Cataloging & Classification I', name_ar: 'الفهرسة والتصنيف 1', credit_hours: 3, semester: 3, depts: ['LIS'], lab: 1 },
  { code: 'IS203',  name: 'Economics for Information Systems', name_ar: 'الاقتصاد لنظم المعلومات', credit_hours: 3, semester: 3, depts: ['MIS','AIS','LIS'] },
  { code: 'AIS202', name: 'Accounting Software Lab', name_ar: 'معمل البرمجيات المحاسبية', credit_hours: 3, semester: 3, depts: ['AIS'], lab: 1 },

  // ==================== SEMESTER 4 (5-6 courses/cohort; avg 1.5 labs) ====================
  { code: 'CS205',  name: 'Database Management Systems', name_ar: 'نظم إدارة قواعد البيانات', credit_hours: 3, semester: 4, depts: ['IT','CS','SE'], lab: 1 },
  { code: 'CS206',  name: 'Operating Systems', name_ar: 'نظم التشغيل', credit_hours: 3, semester: 4, depts: ['IT','CS','SE'], practice: 1 },
  { code: 'IT203',  name: 'Computer Networks I', name_ar: 'شبكات الحاسوب 1', credit_hours: 3, semester: 4, depts: ['IT','CS','SE'], lab: 1 },
  { code: 'SE202',  name: 'Software Design & Modeling', name_ar: 'تصميم ونمذجة البرمجيات', credit_hours: 3, semester: 4, depts: ['CS','SE'] },
  { code: 'IT204',  name: 'System Administration I', name_ar: 'إدارة الأنظمة 1', credit_hours: 3, semester: 4, depts: ['IT'] },
  { code: 'CS207',  name: 'Numerical Methods', name_ar: 'الطرق العددية', credit_hours: 3, semester: 4, depts: ['CS'], practice: 1 },
  { code: 'SE203',  name: 'Human Factors in Software', name_ar: 'العوامل البشرية في البرمجيات', credit_hours: 3, semester: 4, depts: ['SE'] },
  { code: 'IS204',  name: 'Systems Analysis & Design II', name_ar: 'تحليل وتصميم النظم 2', credit_hours: 3, semester: 4, depts: ['MIS','AIS','LIS'] },
  { code: 'IS205',  name: 'Business Application Programming', name_ar: 'برمجة تطبيقات الأعمال', credit_hours: 3, semester: 4, depts: ['MIS','AIS','LIS'], lab: 1 },
  { code: 'MIS202', name: 'Management Information Systems I', name_ar: 'نظم المعلومات الإدارية 1', credit_hours: 3, semester: 4, depts: ['MIS','AIS'] },
  { code: 'AIS203', name: 'Managerial Accounting', name_ar: 'المحاسبة الإدارية', credit_hours: 3, semester: 4, depts: ['AIS'], practice: 1 },
  { code: 'MIS203', name: 'E-Commerce Foundations', name_ar: 'أساسيات التجارة الإلكترونية', credit_hours: 3, semester: 4, depts: ['MIS'] },
  { code: 'LIS202', name: 'Information Sources & Reference', name_ar: 'مصادر المعلومات والمراجع', credit_hours: 3, semester: 4, depts: ['LIS'] },
  { code: 'LIS203', name: 'Digital Cataloging Systems', name_ar: 'نظم الفهرسة الرقمية', credit_hours: 3, semester: 4, depts: ['LIS'] },

  // ==================== SEMESTER 5 (4-5 courses/cohort; avg 1.0 lab) ====================
  { code: 'CS301',  name: 'Design & Analysis of Algorithms', name_ar: 'تصميم وتحليل الخوارزميات', credit_hours: 3, semester: 5, depts: ['CS','SE'], practice: 1 },
  { code: 'IT301',  name: 'Computer Networks II', name_ar: 'شبكات الحاسوب 2', credit_hours: 3, semester: 5, depts: ['IT','CS'], lab: 1 },
  { code: 'SE301',  name: 'Software Construction & Testing', name_ar: 'بناء واختبار البرمجيات', credit_hours: 3, semester: 5, depts: ['SE'], lab: 1 },
  { code: 'IT302',  name: 'Information Security Basics', name_ar: 'أساسيات أمن المعلومات', credit_hours: 3, semester: 5, depts: ['IT','SE'] },
  { code: 'CS302',  name: 'Theory of Computation', name_ar: 'نظرية الحوسبة', credit_hours: 3, semester: 5, depts: ['CS'] },
  { code: 'IT303',  name: 'Cloud & Virtualization', name_ar: 'الحوسبة السحابية والمحاكاة الافتراضية', credit_hours: 3, semester: 5, depts: ['IT'] },
  { code: 'SE302',  name: 'Software Project Management', name_ar: 'إدارة مشاريع البرمجيات', credit_hours: 3, semester: 5, depts: ['SE'] },
  { code: 'CS303',  name: 'Programming Languages Paradigms', name_ar: 'أنماط لغات البرمجة', credit_hours: 3, semester: 5, depts: ['CS'] },
  { code: 'IT304',  name: 'Enterprise Networking', name_ar: 'شبكات المؤسسات', credit_hours: 3, semester: 5, depts: ['IT'] },
  { code: 'IS301',  name: 'Enterprise Resource Planning (ERP)', name_ar: 'تخطيط موارد المؤسسات', credit_hours: 3, semester: 5, depts: ['MIS','AIS'], lab: 1 },
  { code: 'IS302',  name: 'IS Project Management', name_ar: 'إدارة مشاريع نظم المعلومات', credit_hours: 3, semester: 5, depts: ['MIS','AIS','LIS'] },
  { code: 'MIS301', name: 'Decision Support Systems', name_ar: 'نظم دعم القرار', credit_hours: 3, semester: 5, depts: ['MIS'] },
  { code: 'AIS301', name: 'Accounting Information Systems I', name_ar: 'نظم المعلومات المحاسبية 1', credit_hours: 3, semester: 5, depts: ['AIS'], practice: 1 },
  { code: 'LIS301', name: 'Digital Libraries & Repositories', name_ar: 'المكتبات الرقمية والمستودعات', credit_hours: 3, semester: 5, depts: ['LIS'], lab: 1 },
  { code: 'MIS302', name: 'Business Process Modeling', name_ar: 'نمذجة عمليات الأعمال', credit_hours: 3, semester: 5, depts: ['MIS'] },
  { code: 'AIS302', name: 'Auditing Foundations', name_ar: 'أسس المراجعة والتدقيق', credit_hours: 3, semester: 5, depts: ['AIS'] },
  { code: 'LIS302', name: 'Indexing & Abstracting', name_ar: 'التكشيف والاستخلاص', credit_hours: 3, semester: 5, depts: ['LIS'] },
  { code: 'LIS303', name: 'Information Architecture', name_ar: 'معمارية المعلومات', credit_hours: 3, semester: 5, depts: ['LIS'] },

  // ==================== SEMESTER 6 (4-5 courses/cohort; avg 1.0 lab) ====================
  { code: 'CS304',  name: 'Artificial Intelligence', name_ar: 'الذكاء الاصطناعي', credit_hours: 3, semester: 6, depts: ['CS','IT'], lab: 1 },
  { code: 'SE303',  name: 'Software Architecture', name_ar: 'معمارية البرمجيات', credit_hours: 3, semester: 6, depts: ['SE'], lab: 1 },
  { code: 'CS305',  name: 'Compiler Construction', name_ar: 'بناء المترجمات', credit_hours: 3, semester: 6, depts: ['CS'] },
  { code: 'IT305',  name: 'Cybersecurity & Forensics', name_ar: 'الأمن السيبراني والتحقيق الرقمي', credit_hours: 3, semester: 6, depts: ['IT'] },
  { code: 'SE304',  name: 'Agile Software Development', name_ar: 'تطوير البرمجيات الرشيق', credit_hours: 3, semester: 6, depts: ['SE'] },
  { code: 'CS306',  name: 'Computer Graphics', name_ar: 'رسوميات الحاسوب', credit_hours: 3, semester: 6, depts: ['CS'] },
  { code: 'IT306',  name: 'Mobile Application Development', name_ar: 'تطوير تطبيقات الهواتف الذكية', credit_hours: 3, semester: 6, depts: ['IT','SE'] },
  { code: 'SE305',  name: 'Formal Methods in SE', name_ar: 'الطرق الصورية في هندسة البرمجيات', credit_hours: 3, semester: 6, depts: ['SE'] },
  { code: 'CS307',  name: 'Parallel & Distributed Computing', name_ar: 'الحوسبة المتوازية والموزعة', credit_hours: 3, semester: 6, depts: ['CS'] },
  { code: 'IT307',  name: 'IT Service Management', name_ar: 'إدارة خدمات تقنية المعلومات', credit_hours: 3, semester: 6, depts: ['IT'] },
  { code: 'IS303',  name: 'Business Intelligence & Analytics', name_ar: 'ذكاء الأعمال وتحليل البيانات', credit_hours: 3, semester: 6, depts: ['MIS','AIS'], lab: 1 },
  { code: 'LIS304', name: 'Metadata & Linked Data', name_ar: 'البيانات الوصفية والبيانات المترابطة', credit_hours: 3, semester: 6, depts: ['LIS'], lab: 1 },
  { code: 'MIS303', name: 'Knowledge Management Systems', name_ar: 'نظم إدارة المعرفة', credit_hours: 3, semester: 6, depts: ['MIS','LIS'] },
  { code: 'AIS303', name: 'IT Auditing & Internal Controls', name_ar: 'تدقيق نظم المعلومات والرقابة الداخلية', credit_hours: 3, semester: 6, depts: ['AIS'] },
  { code: 'MIS304', name: 'Supply Chain Information Systems', name_ar: 'نظم معلومات سلاسل الإمداد', credit_hours: 3, semester: 6, depts: ['MIS'] },
  { code: 'AIS304', name: 'Taxation & Financial Systems', name_ar: 'النظم الضريبية والمالية', credit_hours: 3, semester: 6, depts: ['AIS'] },
  { code: 'LIS305', name: 'Archives & Records Management', name_ar: 'إدارة الأرشيف والوثائق', credit_hours: 3, semester: 6, depts: ['LIS'] },
  { code: 'IS304',  name: 'Research Methodology', name_ar: 'مناهج البحث العلمي', credit_hours: 2, semester: 6, depts: ['MIS','AIS','LIS'] },

  // ==================== SEMESTER 7 (3-4 courses/cohort; avg 0.5 lab) ====================
  { code: 'IT401',  name: 'Network Programming', name_ar: 'برمجة الشبكات', credit_hours: 3, semester: 7, depts: ['IT'], lab: 1 },
  { code: 'IT402',  name: 'Distributed Databases', name_ar: 'قواعد البيانات الموزعة', credit_hours: 3, semester: 7, depts: ['IT'] },
  { code: 'IT403',  name: 'Human-Computer Interaction', name_ar: 'التفاعل بين الإنسان والحاسوب', credit_hours: 3, semester: 7, depts: ['IT'] },
  { code: 'CS401',  name: 'Machine Learning', name_ar: 'تعلم الآلة', credit_hours: 3, semester: 7, depts: ['CS'], lab: 1 },
  { code: 'CS402',  name: 'Natural Language Processing', name_ar: 'معالجة اللغات الطبيعية', credit_hours: 3, semester: 7, depts: ['CS'] },
  { code: 'CS403',  name: 'Cryptography & Network Security', name_ar: 'التشفير وأمن الشبكات', credit_hours: 3, semester: 7, depts: ['CS'] },
  { code: 'SE401',  name: 'Software Quality Assurance', name_ar: 'ضمان جودة البرمجيات', credit_hours: 3, semester: 7, depts: ['SE'], lab: 1 },
  { code: 'SE402',  name: 'DevOps & Release Engineering', name_ar: 'هندسة ديف أوبس والإصدار', credit_hours: 3, semester: 7, depts: ['SE'] },
  { code: 'SE403',  name: 'Software Maintenance & Evolution', name_ar: 'صيانة وتطور البرمجيات', credit_hours: 3, semester: 7, depts: ['SE'] },
  { code: 'MIS401', name: 'Strategic Information Systems', name_ar: 'نظم المعلومات الاستراتيجية', credit_hours: 3, semester: 7, depts: ['MIS'] },
  { code: 'MIS402', name: 'Enterprise Governance & Compliance', name_ar: 'حوكمة المؤسسات والامتثال', credit_hours: 3, semester: 7, depts: ['MIS'] },
  { code: 'MIS403', name: 'Customer Relationship Systems', name_ar: 'نظم إدارة علاقات العملاء', credit_hours: 3, semester: 7, depts: ['MIS'] },
  { code: 'AIS401', name: 'Advanced Accounting Systems', name_ar: 'نظم المحاسبة المتقدمة', credit_hours: 3, semester: 7, depts: ['AIS'] },
  { code: 'AIS402', name: 'Financial Risk & Fraud Analytics', name_ar: 'تحليل المخاطر المالية والاحتيال', credit_hours: 3, semester: 7, depts: ['AIS'] },
  { code: 'AIS403', name: 'Banking Information Systems', name_ar: 'نظم المعلومات المصرفية', credit_hours: 3, semester: 7, depts: ['AIS'] },
  { code: 'LIS401', name: 'Information Retrieval Systems', name_ar: 'نظم استرجاع المعلومات', credit_hours: 3, semester: 7, depts: ['LIS'] },
  { code: 'LIS402', name: 'Library Automation & Management', name_ar: 'أتمتة وإدارة المكتبات', credit_hours: 3, semester: 7, depts: ['LIS'] },
  { code: 'LIS403', name: 'Digital Preservation', name_ar: 'الحفظ الرقمي للمعلومات', credit_hours: 3, semester: 7, depts: ['LIS'] },

  // ==================== SEMESTER 8 (3-4 courses/cohort; avg 0.5 lab) ====================
  { code: 'IT404',  name: 'Expert Systems', name_ar: 'النظم الخبيرة', credit_hours: 3, semester: 8, depts: ['IT'] },
  { code: 'IT405',  name: 'Computer Ethics & Cyber Law', name_ar: 'أخلاقيات الحاسوب والقانون السيبراني', credit_hours: 2, semester: 8, depts: ['IT'] },
  { code: 'IT406',  name: 'Internet of Things (IoT)', name_ar: 'إنترنت الأشياء', credit_hours: 3, semester: 8, depts: ['IT'] },
  { code: 'CS404',  name: 'Deep Learning Foundations', name_ar: 'أساسيات التعلم العميق', credit_hours: 3, semester: 8, depts: ['CS'] },
  { code: 'CS405',  name: 'Computer Vision', name_ar: 'رؤية الحاسوب', credit_hours: 3, semester: 8, depts: ['CS'] },
  { code: 'CS406',  name: 'Big Data Processing', name_ar: 'معالجة البيانات الضخمة', credit_hours: 3, semester: 8, depts: ['CS'] },
  { code: 'SE404',  name: 'Microservices & Cloud Native SE', name_ar: 'الخدمات المصغرة وهندسة السحابة', credit_hours: 3, semester: 8, depts: ['SE'] },
  { code: 'SE405',  name: 'Software Security Engineering', name_ar: 'هندسة أمن البرمجيات', credit_hours: 3, semester: 8, depts: ['SE'] },
  { code: 'SE406',  name: 'Software Metrics & Verification', name_ar: 'مقاييس البرمجيات والتحقق', credit_hours: 3, semester: 8, depts: ['SE'] },
  { code: 'MIS404', name: 'Data Mining for Business', name_ar: 'التنقيب في البيانات للأعمال', credit_hours: 3, semester: 8, depts: ['MIS'], lab: 1 },
  { code: 'MIS405', name: 'Digital Transformation Strategy', name_ar: 'استراتيجية التحول الرقمي', credit_hours: 3, semester: 8, depts: ['MIS'] },
  { code: 'MIS406', name: 'IT Economics & Valuation', name_ar: 'اقتصاديات وتقييم تقنية المعلومات', credit_hours: 3, semester: 8, depts: ['MIS'] },
  { code: 'AIS404', name: 'Forensic Accounting Systems', name_ar: 'نظم المحاسبة الجنائية', credit_hours: 3, semester: 8, depts: ['AIS'], lab: 1 },
  { code: 'AIS405', name: 'ERP Financial Modules', name_ar: 'الوحدات المالية في نظم ERP', credit_hours: 3, semester: 8, depts: ['AIS'] },
  { code: 'AIS406', name: 'Corporate Financial Reporting', name_ar: 'التقارير المالية للشركات', credit_hours: 3, semester: 8, depts: ['AIS'] },
  { code: 'LIS404', name: 'Knowledge Organization Systems', name_ar: 'نظم تنظيم المعرفة', credit_hours: 3, semester: 8, depts: ['LIS'], lab: 1 },
  { code: 'LIS405', name: 'Information Literacy & User Studies', name_ar: 'الوعي المعلوماتي ودراسات المستفيدين', credit_hours: 3, semester: 8, depts: ['LIS'] },
  { code: 'LIS406', name: 'Bibliometrics & Scientometrics', name_ar: 'القياسات الببليومترية والعلمية', credit_hours: 3, semester: 8, depts: ['LIS'] },

  // ==================== SEMESTER 9 (3 courses/cohort; 0 labs) ====================
  { code: 'IT501',  name: 'Advanced Cloud Architecture', name_ar: 'معمارية السحابة المتقدمة', credit_hours: 3, semester: 9, depts: ['IT'] },
  { code: 'IT502',  name: 'IT Governance & Standards', name_ar: 'حوكمة ومعايير تقنية المعلومات', credit_hours: 3, semester: 9, depts: ['IT'] },
  { code: 'IT503',  name: 'IT Graduation Project I', name_ar: 'مشروع التخرج 1 - تقنية المعلومات', credit_hours: 3, semester: 9, depts: ['IT'] },
  { code: 'CS501',  name: 'Advanced Topics in AI', name_ar: 'موضوعات متقدمة في الذكاء الاصطناعي', credit_hours: 3, semester: 9, depts: ['CS'] },
  { code: 'CS502',  name: 'Distributed Systems Design', name_ar: 'تصميم الأنظمة الموزعة', credit_hours: 3, semester: 9, depts: ['CS'] },
  { code: 'CS503',  name: 'CS Graduation Project I', name_ar: 'مشروع التخرج 1 - علوم الحاسوب', credit_hours: 3, semester: 9, depts: ['CS'] },
  { code: 'SE501',  name: 'Enterprise Software Engineering', name_ar: 'هندسة برمجيات المؤسسات', credit_hours: 3, semester: 9, depts: ['SE'] },
  { code: 'SE502',  name: 'Software Reliability Engineering', name_ar: 'هندسة موثوقية البرمجيات', credit_hours: 3, semester: 9, depts: ['SE'] },
  { code: 'SE503',  name: 'SE Graduation Project I', name_ar: 'مشروع التخرج 1 - هندسة البرمجيات', credit_hours: 3, semester: 9, depts: ['SE'] },
  { code: 'MIS501', name: 'Executive Information Systems', name_ar: 'نظم معلومات الإدارة العليا', credit_hours: 3, semester: 9, depts: ['MIS'] },
  { code: 'MIS502', name: 'Innovation & Tech Entrepreneurship', name_ar: 'الابتكار وريادة الأعمال التقنية', credit_hours: 3, semester: 9, depts: ['MIS'] },
  { code: 'MIS503', name: 'MIS Graduation Project I', name_ar: 'مشروع التخرج 1 - نظم إدارية', credit_hours: 3, semester: 9, depts: ['MIS'] },
  { code: 'AIS501', name: 'International Financial Standards IS', name_ar: 'معايير التقارير المالية الدولية', credit_hours: 3, semester: 9, depts: ['AIS'] },
  { code: 'AIS502', name: 'Strategic Cost Management', name_ar: 'الإدارة الاستراتيجية للتكاليف', credit_hours: 3, semester: 9, depts: ['AIS'] },
  { code: 'AIS503', name: 'AIS Graduation Project I', name_ar: 'مشروع التخرج 1 - نظم محاسبية', credit_hours: 3, semester: 9, depts: ['AIS'] },
  { code: 'LIS501', name: 'Semantic Web & Ontologies', name_ar: 'الويب الدلالي والأنطولوجيات', credit_hours: 3, semester: 9, depts: ['LIS'] },
  { code: 'LIS502', name: 'Information Policy & Copyright', name_ar: 'سياسات المعلومات وحقوق النشر', credit_hours: 3, semester: 9, depts: ['LIS'] },
  { code: 'LIS503', name: 'LIS Graduation Project I', name_ar: 'مشروع التخرج 1 - المكتبات والمعلومات', credit_hours: 3, semester: 9, depts: ['LIS'] },

  // ==================== SEMESTER 10 (2 courses/cohort; 0 labs) ====================
  { code: 'IT504',  name: 'Emerging IT Seminar', name_ar: 'حلقة نقاش في التقنيات الناشئة', credit_hours: 2, semester: 10, depts: ['IT'] },
  { code: 'IT505',  name: 'IT Graduation Project II', name_ar: 'مشروع التخرج 2 - تقنية المعلومات', credit_hours: 4, semester: 10, depts: ['IT'] },
  { code: 'CS504',  name: 'CS Research Seminar', name_ar: 'حلقة بحث في علوم الحاسوب', credit_hours: 2, semester: 10, depts: ['CS'] },
  { code: 'CS505',  name: 'CS Graduation Project II', name_ar: 'مشروع التخرج 2 - علوم الحاسوب', credit_hours: 4, semester: 10, depts: ['CS'] },
  { code: 'SE504',  name: 'SE Industry Seminar', name_ar: 'حلقة نقاش هندسة البرمجيات', credit_hours: 2, semester: 10, depts: ['SE'] },
  { code: 'SE505',  name: 'SE Graduation Project II', name_ar: 'مشروع التخرج 2 - هندسة البرمجيات', credit_hours: 4, semester: 10, depts: ['SE'] },
  { code: 'MIS504', name: 'MIS Executive Case Studies', name_ar: 'دراسات حالة في النظم الإدارية', credit_hours: 2, semester: 10, depts: ['MIS'] },
  { code: 'MIS505', name: 'MIS Graduation Project II', name_ar: 'مشروع التخرج 2 - نظم إدارية', credit_hours: 4, semester: 10, depts: ['MIS'] },
  { code: 'AIS504', name: 'AIS Audit Case Studies', name_ar: 'دراسات حالة في التدقيق المحاسبي', credit_hours: 2, semester: 10, depts: ['AIS'] },
  { code: 'AIS505', name: 'AIS Graduation Project II', name_ar: 'مشروع التخرج 2 - نظم محاسبية', credit_hours: 4, semester: 10, depts: ['AIS'] },
  { code: 'LIS504', name: 'Contemporary Library Seminar', name_ar: 'حلقة نقاش في المكتبات المعاصرة', credit_hours: 2, semester: 10, depts: ['LIS'] },
  { code: 'LIS505', name: 'LIS Graduation Project II', name_ar: 'مشروع التخرج 2 - المكتبات والمعلومات', credit_hours: 4, semester: 10, depts: ['LIS'] },
];

const DOCTOR_NAMES: Array<{ title: string; name: string; slug: string }> = [
  { title: 'د.', name: 'أحمد محمد الأمين', slug: 'ahmed.alamin' },
  { title: 'د.', name: 'سلمى عبدالله حسن', slug: 'salma.hassan' },
  { title: 'د.', name: 'طارق عثمان إبراهيم', slug: 'tariq.ibrahim' },
  { title: 'د.', name: 'رانيا عبد المتعال', slug: 'rania.abdelmutaal' },
  { title: 'د.', name: 'جعفر زين العابدين', slug: 'jaafar.zain' },
  { title: 'د.', name: 'مها أبو يوسف', slug: 'maha.abuyoussef' },
  { title: 'د.', name: 'عبدالله عادل عبدالله', slug: 'abdullah.adel' },
  { title: 'د.', name: 'مروة فاروق الطيب', slug: 'marwa.farouk' },
  { title: 'د.', name: 'خالد الصادق بشير', slug: 'khalid.bashir' },
  { title: 'د.', name: 'نادية عمر الفاروق', slug: 'nadia.farouk' },
  { title: 'د.', name: 'كمال الدين يوسف', slug: 'kamal.yousif' },
  { title: 'د.', name: 'هشام عبد الرحمن', slug: 'hisham.abdelrahman' },
  { title: 'د.', name: 'آمنة مصطفى علي', slug: 'amna.mustafa' },
  { title: 'د.', name: 'عمر سليمان الطاهر', slug: 'omar.altahir' },
  { title: 'د.', name: 'فاطمة الزهراء محمد', slug: 'fatima.mohamed' },
  { title: 'د.', name: 'وليد بابكر أحمد', slug: 'waleed.babiker' },
  { title: 'د.', name: 'سمية دفع الله', slug: 'sumaya.dafaallah' },
  { title: 'د.', name: 'ياسر حسن المبارك', slug: 'yassir.almubarak' },
  { title: 'د.', name: 'إيمان التوم حمد', slug: 'eman.hamad' },
  { title: 'د.', name: 'صلاح الدين ميرغني', slug: 'salah.mirghani' },
  { title: 'د.', name: 'هبة الله عبد العزيز', slug: 'hiba.abdelaziz' },
  { title: 'د.', name: 'معاوية فضل السيد', slug: 'muawia.fadl' },
  { title: 'د.', name: 'رحاب عثمان خليل', slug: 'rehab.khalil' },
  { title: 'د.', name: 'مجدي عبد الله نصر', slug: 'magdi.nasr' },
  { title: 'د.', name: 'وفاء الحاج آدم', slug: 'wafaa.adam' },
  { title: 'د.', name: 'عادل التجاني موسى', slug: 'adel.musa' },
  { title: 'د.', name: 'سارة إدريس محمد', slug: 'sara.idris' },
  { title: 'د.', name: 'فيصل عوض الكريم', slug: 'faisal.awad' },
  { title: 'د.', name: 'ريم عبد الوهاب', slug: 'reem.abdelwahab' },
  { title: 'د.', name: 'نزار محي الدين', slug: 'nizar.mohieldin' },
  { title: 'د.', name: 'لبنى الصديق عمر', slug: 'lubna.siddig' },
  { title: 'د.', name: 'بدر الدين حسين', slug: 'badr.hussein' },
  { title: 'د.', name: 'تغريد الهادي سالم', slug: 'taghreed.salim' },
  { title: 'د.', name: 'عصام الدين عباس', slug: 'essam.abbas' },
  { title: 'د.', name: 'أميمة كمال جعفر', slug: 'umaima.jaafar' },
  { title: 'د.', name: 'مصعب الزبير طه', slug: 'musab.taha' },
];

const TEACHER_NAMES: Array<{ title: string; name: string; slug: string }> = [
  { title: 'أ.', name: 'منى حسين إدريس', slug: 'ta.mona.idris' },
  { title: 'أ.', name: 'هند أحمد عبد الرحمن', slug: 'ta.hind.ahmed' },
  { title: 'أ.', name: 'هيثم عبد الرحمن', slug: 'ta.haitham.abdelrahman' },
  { title: 'أ.', name: 'زيد محمد صالح', slug: 'ta.zaid.saleh' },
  { title: 'أ.', name: 'علياء عثمان نور', slug: 'ta.alia.noor' },
  { title: 'أ.', name: 'محمد الفاتح حسن', slug: 'ta.alfatih.hassan' },
  { title: 'أ.', name: 'رغد الطيب عمر', slug: 'ta.raghad.omar' },
  { title: 'أ.', name: 'أيمن عباس إبراهيم', slug: 'ta.ayman.ibrahim' },
  { title: 'أ.', name: 'تسنيم يوسف علي', slug: 'ta.tasneem.ali' },
  { title: 'أ.', name: 'مازن عبد الله حمد', slug: 'ta.mazin.hamad' },
  { title: 'أ.', name: 'دعاء محجوب بشير', slug: 'ta.duaa.bashir' },
  { title: 'أ.', name: 'أنس مصطفى الطاهر', slug: 'ta.anas.altahir' },
  { title: 'أ.', name: 'شهد خالد ميرغني', slug: 'ta.shahd.mirghani' },
  { title: 'أ.', name: 'حسام الدين علي', slug: 'ta.hossam.ali' },
  { title: 'أ.', name: 'مآب سليمان آدم', slug: 'ta.maab.adam' },
  { title: 'أ.', name: 'مهند الصادق موسى', slug: 'ta.muhanad.musa' },
];

export function buildUniversityDataset(splitMode: SplitMode = 'separate_sections'): SeedDataset {
  const settings: TimetableSettingsInput = {
    working_days: [0, 1, 2, 3, 4], // Sun..Thu
    slot_duration_minutes: 120,
    day_start_time: '08:00',
    day_end_time: '17:00',
    breaks: [{ start_time: '12:00', end_time: '13:00', label: 'Midday Break' }],
    split_mode: splitMode,
    max_consecutive_hours_cohort: 4,
    max_doctor_days_per_week: 2,
  };

  // 10 batches (entry years 2026 down to 2017 -> semesters 1..10)
  const batches: SeedBatch[] = Array.from({ length: 10 }, (_, idx) => {
    const sem = idx + 1;
    const yr = 2026 - idx;
    return { entry_year: yr, name: `دفعة ${yr}`, current_semester: sem };
  });

  // 20 rooms: 19 active (3 Large, 5 Medium, 5 Small, 6 Computer Labs @ 40) + 1 inactive maintenance room
  const rooms: RoomInput[] = [
    { id: 1,  name: 'Hall A',      name_ar: 'القاعة الكبرى أ', type: 'lecture_hall', capacity: 320, lab_type: null, building: 'Main Building', is_active: true, availability: fullAvailability(1) },
    { id: 2,  name: 'Hall B',      name_ar: 'القاعة الكبرى ب', type: 'lecture_hall', capacity: 220, lab_type: null, building: 'Main Building', is_active: true, availability: fullAvailability(2) },
    { id: 3,  name: 'Hall C',      name_ar: 'القاعة الكبرى ج', type: 'lecture_hall', capacity: 200, lab_type: null, building: 'Main Building', is_active: true, availability: fullAvailability(3) },
    { id: 4,  name: 'Hall M1',     name_ar: 'قاعة متوسطة 1',  type: 'lecture_hall', capacity: 90,  lab_type: null, building: 'Wing A', is_active: true, availability: fullAvailability(4) },
    { id: 5,  name: 'Hall M2',     name_ar: 'قاعة متوسطة 2',  type: 'lecture_hall', capacity: 85,  lab_type: null, building: 'Wing A', is_active: true, availability: fullAvailability(5) },
    { id: 6,  name: 'Hall M3',     name_ar: 'قاعة متوسطة 3',  type: 'lecture_hall', capacity: 80,  lab_type: null, building: 'Wing A', is_active: true, availability: fullAvailability(6) },
    { id: 7,  name: 'Hall M4',     name_ar: 'قاعة متوسطة 4',  type: 'lecture_hall', capacity: 75,  lab_type: null, building: 'Wing B', is_active: true, availability: fullAvailability(7) },
    // Restricted Room 1: Hall M5 available morning only (08:00-12:00)
    {
      id: 8, name: 'Hall M5', name_ar: 'قاعة متوسطة 5', type: 'lecture_hall', capacity: 70, lab_type: null, building: 'Wing B', is_active: true,
      availability: ALL_WORKING_DAYS.map((d) => ({ room_id: 8, day_of_week: d, start_time: '08:00', end_time: '12:00' })),
    },
    { id: 9,  name: 'Room S1',     name_ar: 'قاعة صغيرة 1',   type: 'lecture_hall', capacity: 50,  lab_type: null, building: 'Wing B', is_active: true, availability: fullAvailability(9) },
    { id: 10, name: 'Room S2',     name_ar: 'قاعة صغيرة 2',   type: 'lecture_hall', capacity: 50,  lab_type: null, building: 'Wing B', is_active: true, availability: fullAvailability(10) },
    { id: 11, name: 'Room S3',     name_ar: 'قاعة صغيرة 3',   type: 'lecture_hall', capacity: 45,  lab_type: null, building: 'Wing C', is_active: true, availability: fullAvailability(11) },
    { id: 12, name: 'Room S4',     name_ar: 'قاعة صغيرة 4',   type: 'lecture_hall', capacity: 45,  lab_type: null, building: 'Wing C', is_active: true, availability: fullAvailability(12) },
    // Restricted Room 2: Room S5 unavailable on Thu afternoon (day 4 ends at 12:00)
    {
      id: 13, name: 'Room S5', name_ar: 'قاعة صغيرة 5', type: 'lecture_hall', capacity: 45, lab_type: null, building: 'Wing C', is_active: true,
      availability: ALL_WORKING_DAYS.map((d) => ({
        room_id: 13,
        day_of_week: d,
        start_time: '08:00',
        end_time: d === 4 ? '12:00' : '17:00',
      })),
    },
    // 6 Unified Computer Labs (40 seats each -> 120 lab slots/week)
    { id: 14, name: 'Comp Lab 1',  name_ar: 'معمل الحاسوب 1',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(14) },
    { id: 15, name: 'Comp Lab 2',  name_ar: 'معمل الحاسوب 2',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(15) },
    { id: 16, name: 'Comp Lab 3',  name_ar: 'معمل الحاسوب 3',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(16) },
    { id: 17, name: 'Comp Lab 4',  name_ar: 'معمل الحاسوب 4',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(17) },
    { id: 18, name: 'Comp Lab 5',  name_ar: 'معمل الحاسوب 5',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(18) },
    { id: 19, name: 'Comp Lab 6',  name_ar: 'معمل الحاسوب 6',  type: 'lab', capacity: 40, lab_type: 'computer', building: 'Lab Complex', is_active: true, availability: fullAvailability(19) },
    // 1 Inactive test room (must never be scheduled)
    { id: 20, name: 'Hall M6 (Maintenance)', name_ar: 'قاعة صيانة 6', type: 'lecture_hall', capacity: 80, lab_type: null, building: 'Wing C', is_active: false, availability: fullAvailability(20) },
  ];

  // 60 Cohorts + balanced subgroups (G1 / G2 against 40-seat lab capacity)
  const cohorts: CohortInput[] = [];
  let nextCohortId = 1;
  let nextSubgroupId = 1;
  const deptByCode = new Map(SEED_DEPARTMENTS.map((d) => [d.code, d]));

  for (let sem = 1; sem <= 10; sem++) {
    for (const dept of SEED_DEPARTMENTS) {
      const count = COHORT_COUNTS[dept.code][sem - 1];
      const groups = Math.max(1, Math.ceil(count / 40));
      const base = Math.floor(count / groups);
      const rem = count % groups;
      const cohortId = nextCohortId++;
      const subgroups = Array.from({ length: groups }, (_, gIdx) => ({
        id: nextSubgroupId++,
        cohort_id: cohortId,
        code: `G${gIdx + 1}`,
        student_count: base + (gIdx < rem ? 1 : 0),
      }));
      cohorts.push({
        id: cohortId,
        department_id: dept.id,
        department_code: dept.code,
        semester: sem,
        student_count: count,
        target_active_days: TARGET_ACTIVE_DAYS[sem - 1],
        subgroups,
      });
    }
  }

  // 36 Doctors (available_days mixing 3, 4, 5 days) + 16 Teachers/TAs (4-5 days)
  const dayPatterns3: number[][] = [
    [0, 1, 2],
    [1, 2, 3],
    [2, 3, 4],
    [0, 2, 4],
    [0, 1, 3],
    [1, 3, 4],
  ];
  const dayPatterns4: number[][] = [
    [0, 1, 2, 3],
    [1, 2, 3, 4],
    [0, 1, 3, 4],
    [0, 2, 3, 4],
  ];

  const staff: Array<StaffInput & { email: string }> = [];
  for (let i = 0; i < DOCTOR_NAMES.length; i++) {
    const d = DOCTOR_NAMES[i];
    const avail =
      i % 3 === 0
        ? dayPatterns3[i % dayPatterns3.length]
        : i % 3 === 1
          ? dayPatterns4[i % dayPatterns4.length]
          : ALL_WORKING_DAYS;
    staff.push({
      id: i + 1,
      full_name: d.name,
      title: d.title,
      email: `${d.slug}@nelearn.edu`,
      staff_role: 'doctor',
      available_days: avail,
      max_days_per_week: null, // inherits global 2 days/week
      is_active: true,
    });
  }
  for (let i = 0; i < TEACHER_NAMES.length; i++) {
    const t = TEACHER_NAMES[i];
    const avail = i % 3 === 0 ? dayPatterns4[i % dayPatterns4.length] : ALL_WORKING_DAYS;
    staff.push({
      id: DOCTOR_NAMES.length + i + 1,
      full_name: t.name,
      title: t.title,
      email: `${t.slug}@nelearn.edu`,
      staff_role: 'teacher',
      available_days: avail,
      max_days_per_week: null,
      is_active: true,
    });
  }

  // Build courses, course_targets, and realistic department-aligned course_doctors:
  // - Every course has EXACTLY 1 Doctor (no multi-doctor splits on a single course)
  // - Each of the 36 doctors belongs to a department specialty (6 doctors per dept) and teaches 4-5 related courses
  // - Every lab/practice course has EXACTLY 1 dedicated TA from the matching track (Computing vs IS)
  const courses: CourseInput[] = [];
  const courseTargets: CourseTargetInput[] = [];
  const courseDoctors: CourseDoctorInput[] = [];

  const numDoctors = DOCTOR_NAMES.length; // 36 (6 per department: IT, CS, SE, MIS, AIS, LIS)
  const numTeachers = TEACHER_NAMES.length; // 16 (10 Computing TAs, 6 IS TAs)

  // Partition 36 doctors into 6 department pools of 6 doctors each
  const deptPools: Record<string, number[]> = {
    IT:  [1, 2, 3, 4, 5, 6],
    CS:  [7, 8, 9, 10, 11, 12],
    SE:  [13, 14, 15, 16, 17, 18],
    MIS: [19, 20, 21, 22, 23, 24],
    AIS: [25, 26, 27, 28, 29, 30],
    LIS: [31, 32, 33, 34, 35, 36],
  };
  const docLoad = new Map<number, number>();
  for (let d = 1; d <= numDoctors; d++) docLoad.set(d, 0);

  const computingTAs = Array.from({ length: 10 }, (_, k) => numDoctors + k + 1); // 37..46
  const isTAs = Array.from({ length: numTeachers - 10 }, (_, k) => numDoctors + 10 + k + 1); // 47..52
  const taLoad = new Map<number, number>();
  for (let t = numDoctors + 1; t <= numDoctors + numTeachers; t++) taLoad.set(t, 0);

  function pickLeastLoaded(pool: number[], loadMap: Map<number, number>, weight = 1): number {
    let best = pool[0];
    let bestLoad = loadMap.get(best) ?? 0;
    for (const id of pool) {
      const l = loadMap.get(id) ?? 0;
      if (l < bestLoad) {
        best = id;
        bestLoad = l;
      }
    }
    loadMap.set(best, bestLoad + weight);
    return best;
  }

  for (let i = 0; i < COURSE_SPECS.length; i++) {
    const spec = COURSE_SPECS[i];
    const courseId = i + 1;
    const labCount = spec.lab ?? 0;
    const pracCount = spec.practice ?? 0;

    courses.push({
      id: courseId,
      code: spec.code,
      name: spec.name,
      name_ar: spec.name_ar,
      credit_hours: spec.credit_hours,
      lecture_sessions_per_week: 1, // 1 across the board per user decision
      lab_sessions_per_week: labCount,
      practice_sessions_per_week: pracCount,
      required_lab_type: labCount > 0 ? 'computer' : null,
    });

    for (const deptCode of spec.depts) {
      const dept = deptByCode.get(deptCode)!;
      courseTargets.push({
        course_id: courseId,
        department_id: dept.id,
        semester: spec.semester,
      });
    }

    // Pick 1 Doctor from the union of participating departments' specialist pools (least-loaded for balanced 4-5 courses/doc)
    const candidateDocs = spec.depts.flatMap((d) => deptPools[d] ?? []);
    const uniqueCandidateDocs = candidateDocs.length > 0 ? Array.from(new Set(candidateDocs)) : Array.from({ length: numDoctors }, (_, k) => k + 1);
    const docId = pickLeastLoaded(uniqueCandidateDocs, docLoad, 1);
    courseDoctors.push({ course_id: courseId, doctor_id: docId });

    // Pick 1 dedicated TA from the matching track (Computing vs IS) weighted by session count
    if (labCount > 0 || pracCount > 0) {
      const isComputing = spec.depts.some((d) => d === 'IT' || d === 'CS' || d === 'SE');
      const taPool = isComputing ? computingTAs : isTAs;
      const sessionWeight = spec.depts.length * (labCount + pracCount);
      const teacherId = pickLeastLoaded(taPool, taLoad, sessionWeight);
      courseDoctors.push({ course_id: courseId, doctor_id: teacherId });
    }
  }

  return {
    departments: SEED_DEPARTMENTS,
    batches,
    settings,
    rooms,
    staff,
    cohorts,
    courses,
    courseTargets,
    courseDoctors,
  };
}

export function toSchedulerInput(ds: SeedDataset): SchedulerInput {
  return {
    settings: ds.settings,
    rooms: ds.rooms,
    staff: ds.staff,
    cohorts: ds.cohorts,
    courses: ds.courses,
    courseTargets: ds.courseTargets,
    courseDoctors: ds.courseDoctors,
  };
}
