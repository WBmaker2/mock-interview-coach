import type {
  CompetencyTag,
  InterviewType,
  JobFamily,
  QuestionCategory,
} from "../domain/types";

export const COMPETENCY_TAGS: CompetencyTag[] = [
  "소통",
  "협업",
  "문제해결",
  "책임감",
  "창의성",
  "리더십",
  "성실성",
  "전문성",
  "도전정신",
  "배려",
];

export const INTERVIEW_TYPES: InterviewType[] = [
  "career",
  "club",
  "college",
  "parttime",
  "custom",
];

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  career: "진로·직업 면접",
  club: "동아리·학생회 임원",
  college: "대입 면접",
  parttime: "아르바이트·첫 취업",
  custom: "자유 연습",
};

export const INTERVIEW_TYPE_HINTS: Record<InterviewType, string> = {
  career: "관심 직업과 진로를 묻는 기본 면접",
  club: "동아리·학생회 임원 지원 면접",
  college: "대입 면접(학생부·전공 적합성 중심)",
  parttime: "아르바이트·첫 취업 면접",
  custom: "유형에 상관없이 자유롭게 연습",
};

export const INTERVIEW_TYPE_SUGGESTED_COMPETENCIES: Record<InterviewType, CompetencyTag[]> = {
  career: ["전문성", "성실성", "도전정신"],
  club: ["리더십", "소통", "책임감"],
  college: ["전문성", "배려", "성실성"],
  parttime: ["책임감", "소통", "성실성"],
  custom: ["소통", "협업", "문제해결"],
};

export const JOB_FAMILIES: JobFamily[] = [
  "education",
  "healthcare",
  "it",
  "engineering",
  "business",
  "service",
  "media",
  "art",
  "public",
  "environment",
  "research",
  "other",
];

export const FAMILY_LABELS: Record<JobFamily, string> = {
  education: "교육",
  healthcare: "보건·의료",
  it: "IT·소프트웨어",
  engineering: "공학·제조",
  business: "경영·사무",
  service: "서비스",
  media: "미디어·콘텐츠",
  art: "예술·디자인",
  public: "공공·행정",
  environment: "환경·농림",
  research: "연구·과학",
  other: "기타",
};

export const JOB_FAMILY_HINTS: Record<JobFamily, string> = {
  education: "교사, 강사, 보육교사, 교육 기획",
  healthcare: "간호사, 의사, 약사, 물리치료사, 영양사",
  it: "웹 개발자, 앱 개발자, 데이터 분석가, 보안 담당",
  engineering: "기계·전기 기술자, 용접, 자동차 정비, 설비",
  business: "회계, 사무, 인사, 마케팅, 금융",
  service: "바리스타, 조리사, 제과제빵, 미용, 호텔·관광",
  media: "기자, PD, 영상 편집, 유튜브 크리에이터, 홍보",
  art: "디자이너, 웹툰 작가, 음악가, 사진작가, 공예가",
  public: "공무원, 경찰, 소방관, 사회복지사, 군인",
  environment: "환경 기사, 조경, 농업, 임업, 해양",
  research: "연구원, 과학자, 데이터 연구, 학술 연구",
  other: "위 직무군에 딱 맞지 않는 직업",
};

export const CATEGORY_LABELS: Record<QuestionCategory, string> = {
  motivation: "지원 동기·직무",
  experience: "경험·상황",
  collaboration: "협업·갈등",
  growth: "성장·마무리",
};

export const CATEGORY_ORDER: QuestionCategory[] = [
  "motivation",
  "experience",
  "collaboration",
  "growth",
];

/** 직업 문자열에서 직무군을 추정하는 키워드 사전 (소문자·공백 제거 후 부분 일치) */
export const FAMILY_KEYWORDS: Record<JobFamily, string[]> = {
  education: [
    "교사", "교수", "강사", "교육", "초등", "중등", "유치원", "보육", "교재",
    "학원", "튜터", "장학", "진로", "입시", "교직",
  ],
  healthcare: [
    "간호", "의사", "병원", "의료", "보건", "약사", "물리치료", "작업치료",
    "치위생", "치과", "응급", "임상", "제약", "요양", "영양사", "방사선",
    "수의사", "보호사", "조무사", "의무", "약학",
  ],
  it: [
    "웹", "소프트웨어", "개발", "프로그래", "데이터", "앱", "컴퓨터", "네트워크",
    "보안", "게임", "it", "ai", "인공지능", "정보", "코딩", "서버", "클라우드",
    "디지털", "ui", "ux", "알고리즘",
  ],
  engineering: [
    "기계", "전기", "전자", "화학", "토목", "건축", "용접", "자동차", "정비",
    "설비", "로봇", "제조", "생산", "금형", "배관", "에너지", "반도체", "항공",
    "조선", "산업", "설계",
  ],
  business: [
    "회계", "사무", "경영", "마케팅", "영업", "인사", "재무", "은행", "금융",
    "비서", "유통", "물류", "창업", "컨설팅", "투자", "보험", "세무", "구매",
  ],
  service: [
    "바리스타", "요리", "조리", "제과", "제빵", "미용", "헤어", "뷰티", "호텔",
    "관광", "승무원", "서비스", "판매", "카페", "식품", "외식", "여행", "웨딩",
    "안경", "바텐더", "패션모델",
  ],
  media: [
    "미디어", "영상", "방송", "유튜브", "콘텐츠", "신문", "기자", "편집", "촬영",
    "pd", "크리에이터", "홍보", "광고", "방송작가", "카피라이터",
  ],
  art: [
    "디자인", "미술", "음악", "무용", "연기", "배우", "만화", "웹툰", "공예",
    "사진", "패션", "일러스트", "피아노", "성악", "조소", "화가", "작곡",
  ],
  public: [
    "공무원", "행정", "경찰", "소방", "군인", "공직", "지자체", "국세", "우편",
    "집배", "법원", "검찰", "사회복지", "복지", "공공", "9급", "7급",
  ],
  environment: [
    "환경", "생태", "탄소", "재활용", "수질", "대기", "산림", "조경", "농업",
    "원예", "축산", "임업", "해양", "기상", "지질", "농림", "수산",
  ],
  research: [
    "연구", "과학", "실험", "탐구", "천문", "물리", "생물", "수학", "통계",
    "인문", "역사", "철학", "사회조사", "연구소", "학자", "박사",
  ],
  other: [],
};

export const JOB_SUGGESTIONS: string[] = [
  "간호사",
  "웹 개발자",
  "초등교사",
  "바리스타",
  "경찰관",
  "회계 사무원",
  "유튜브 크리에이터",
  "디자이너",
  "용접 기술자",
  "환경 기사",
  "연구원",
  "학생회 임원",
];

/** 공고 키워드 사전 (60개) — 허용된 일반 역량·업무 용어만 사용 */
export const POSTING_KEYWORDS: string[] = [
  "협업",
  "고객 응대",
  "데이터 분석",
  "안전",
  "품질",
  "일정 관리",
  "문서 작성",
  "문제 해결",
  "유지 보수",
  "팀 프로젝트",
  "의사소통",
  "리더십",
  "책임감",
  "성실성",
  "창의성",
  "꼼꼼함",
  "기획",
  "보고서 작성",
  "엑셀",
  "회계",
  "고객 관리",
  "친절",
  "위생 관리",
  "재고 관리",
  "매장 관리",
  "조리",
  "제조",
  "검사",
  "포장",
  "납기",
  "원가",
  "영업",
  "마케팅",
  "SNS 운영",
  "영상 편집",
  "디자인",
  "프로그래밍",
  "테스트",
  "배포",
  "보안",
  "네트워크",
  "전기",
  "용접",
  "설비",
  "점검",
  "교육",
  "상담",
  "돌봄",
  "간호",
  "응급",
  "환자",
  "고객",
  "서비스",
  "예절",
  "체력",
  "외국어",
  "자격증",
  "컴퓨터 활용",
  "갈등 관리",
  "시간 관리",
];

export const DISCLAIMER =
  "이 리포트는 면접 연습 기록이며 평가·합격 예측이 아닙니다. 답변 메모 기준으로 정리했으니 실제 말한 내용과 다를 수 있어요.";
