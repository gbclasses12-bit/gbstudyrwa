export interface RwaBatch {
  id: string;
  slug?: string;
  title: string;
  thumbnail?: string;
  exam?: string;
  price?: string;
  access?: string;
  validityLabel?: string;
  end_date?: number | string;
  hasDemo?: boolean;
  isActiveToken?: boolean;
  is_trending?: string;
}

export interface RwaSubject {
  subjectid: string;
  subject_name: string;
  subject_logo?: string;
  topic_count?: number | string;
}

export interface RwaTopic {
  topicid: string;
  topic_name: string;
  topic_logo?: string;
  sortingparam?: number | string;
}

export interface RwaItem {
  id: string;
  video_id?: string;
  Title?: string;
  title?: string;
  thumbnail?: string;
  thumbnailUrl?: string;
  duration?: string | number | null;
  material_type?: string;
  pdf_link?: string;
  pdf_link2?: string;
  pdf_count?: number | string;
  file_url?: string;
  url?: string;
  ytFlag?: number | string;
  ytFlagWeb?: number | string;
  is_live?: number | string;
  status?: 'live' | 'upcoming' | 'completed';
  startsAt?: string;
  dateLabel?: string;
  courseId?: string;
  courseTitle?: string;
  durationMin?: number;
  recordingReady?: boolean;
  file_link?: string;
  date_and_time?: string;
  addedAt?: string;
  _cat?: 'lectures' | 'classpdf' | 'notes';
  _pdfUrlClean?: string | null;
  _pdfUrlEnc?: string;
  _pdfSlot?: number;
  _fromHub?: boolean;
}

export interface RwaQuality {
  quality: string;
  url: string;
}

export interface RwaExtras {
  demoLessons?: Array<{
    id: string;
    title: string;
    hasVideo?: boolean;
    pdfCount?: number;
    thumbnailUrl?: string;
    addedAt?: string;
  }>;
  pdfs?: Array<{
    id?: string;
    title: string;
    url?: string;
    pdfUrl?: string;
  }>;
  notes?: Array<{
    id?: string;
    title: string;
    url?: string;
    pdfUrl?: string;
  }>;
  testSeries?: Array<{
    id: string;
    title: string;
    startTime?: string | number;
    endTime?: string | number;
  }>;
  links?: Array<{
    id?: string;
    title: string;
    url: string;
  }>;
}

export interface StudyHistoryItem {
  _id: string;
  type: 'lecture' | 'note' | 'dpp-pdf' | 'dpp-quiz';
  contentId: string;
  title: string;
  watchedAt: number;
  url?: string;
  meta?: {
    route?: string;
    courseId?: string;
    batchTitle?: string;
    thumbnail?: string;
    duration?: string;
  };
}
