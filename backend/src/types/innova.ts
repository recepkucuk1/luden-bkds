/**
 * INNOVA BRY API'sinden gelen ham veri tipleri
 * (network keşfinden çıkarıldı, gerçek alan isimleriyle birebir)
 */

export interface InnovaLoginResponse {
  access: string;   // JWT, ~28.5 dk geçerli
  refresh: string;  // 7 gün geçerli
}

export interface InnovaIndividual {
  uuid: string;
  full_name: string;           // "BÜL************ARI" gibi maskeli gelir
  identity_number: string;     // "*******1196" gibi maskeli
  individual_type: number;     // 1 = öğrenci/birey (varsayım)
  gender: 'Erkek' | 'Kadın';
  birth_date: string;          // YYYY-MM-DD
  disability_code: string;     // MEB engel kodu
}

export interface InnovaActivity {
  uuid: string;
  individual_uuid: string;
  activity_type: 'entry' | 'exit';
  activity_time: string;       // ISO 8601 +03:00
  created_at: string;
  updated_at: string;
  is_matched_manually: boolean;
  manuel_match_time: string | null;
  manual_match_similarity_score: number | null;
  roi_url: string;             // kameranın çektiği yüz fotoğrafı
}

export interface InnovaDailySummary {
  individual_uuid: string;
  has_manuel_match: boolean;
  first_entry: string; // ilk "giriş" yönlü okuma — ilk okuma OLMAYABİLİR
  last_exit: string;   // son "çıkış" yönlü okuma — son okuma OLMAYABİLİR
}

export interface InnovaPaginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/**
 * Bizim app'in dışarıya sunduğu zenginleştirilmiş tipler
 */

export interface PresenceItem {
  individual: InnovaIndividual;
  lastActivity: InnovaActivity;
  todayActivityCount: number;
  // Günün ilk ve son OKUMASI — kameranın yazdığı yöne (giriş/çıkış) bakılmaz,
  // çünkü sık karıştırıyor. Tek okuma varsa lastExit null (kişi içeride sayılır).
  firstEntry: string | null;
  lastExit: string | null;
  // "Saymaya devam et"e basıldı: son okuma çıkış sayılmadı, lastExit bu yüzden null
  isContinued: boolean;
  // BRY summary'sinden — o gün manuel eşleştirme yapılmış mı?
  hasManualMatch: boolean;
}

export interface RecentActivityItem {
  activity: InnovaActivity;
  individual: Pick<InnovaIndividual, 'uuid' | 'full_name'>;
}
