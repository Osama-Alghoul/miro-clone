import { create } from 'zustand';

export type Lang = 'en' | 'ar';

const en = {
  appName: 'Lawha',
  tagline: 'A free, private whiteboard. Your boards stay on your device.',
  newBoard: 'New board',
  openFile: 'Open file…',
  myBoards: 'My boards',
  noBoards: 'No boards yet. Create one to get started.',
  untitled: 'Untitled board',
  delete: 'Delete',
  deleteBoardConfirm: 'Delete this board from this device?',
  edited: 'Edited',
  home: 'All boards',
  // tools
  select: 'Select (V)',
  hand: 'Hand (H)',
  sticky: 'Sticky note (N)',
  rect: 'Rectangle (R)',
  ellipse: 'Ellipse (O)',
  diamond: 'Diamond (D)',
  text: 'Text (T)',
  arrow: 'Arrow (A)',
  line: 'Line (L)',
  pen: 'Pen (P)',
  eraser: 'Eraser (E)',
  frame: 'Frame (F)',
  image: 'Image (I)',
  // menu
  menu: 'Menu',
  save: 'Save to computer',
  saveAs: 'Save as…',
  open: 'Open from computer',
  exportPng: 'Export PNG',
  exportSvg: 'Export SVG',
  exportPdf: 'Export PDF',
  exportJson: 'Export JSON',
  language: 'العربية',
  undo: 'Undo (Ctrl+Z)',
  redo: 'Redo (Ctrl+Shift+Z)',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomFit: 'Zoom to fit (Shift+1)',
  saved: 'Saved',
  savedToFile: 'Saved to file',
  shortcuts: 'Keyboard shortcuts',
  // style panel
  fill: 'Fill',
  stroke: 'Stroke',
  textColor: 'Text',
  fontSize: 'Size',
  duplicate: 'Duplicate (Ctrl+D)',
  bringFront: 'Bring to front (])',
  sendBack: 'Send to back ([)',
  arrowStart: 'Start arrowhead',
  arrowEnd: 'End arrowhead',
  lock: 'Lock',
  unlock: 'Unlock',
  frameName: 'Frame',
  emptyHint: 'Pick a tool on the side, or double-click the canvas to add a sticky note.',
  invalidFile: 'This file is not a valid board.',
  thickness: 'Width',
  // sessions
  guest: 'Guest',
  share: 'Share',
  liveSession: 'Live session',
  startSessionTitle: 'Collaborate live',
  startSessionDesc: 'Start a peer-to-peer session and send the link. Everyone connects directly. Nothing goes through a server, and the link carries the encryption key, so share it only with people you trust.',
  yourName: 'Your name',
  startSession: 'Start session',
  inviteLink: 'Invite link',
  copy: 'Copy',
  copied: 'Link copied',
  guestsCanEdit: 'People who join can edit',
  bringEveryone: 'Bring everyone to my view',
  participants: 'People here',
  you: 'you',
  host: 'host',
  canEdit: 'Can edit',
  viewOnly: 'View only',
  follow: 'Follow',
  unfollow: 'Stop following',
  removeUser: 'Remove from session',
  stopSession: 'End my session',
  leaveSession: 'Leave session',
  showCursors: 'Show cursors',
  advanced: 'Connection settings (TURN)',
  turnHelp: "Only needed if people can't connect, for example on strict office or school networks. Enter your own TURN server or a free-tier one.",
  turnUrl: 'TURN URL (turn:host:port)',
  turnUser: 'Username',
  turnPass: 'Password',
  apply: 'Save',
  connecting: 'Connecting…',
  waitingForPeers: 'Waiting for others to join…',
  following: 'Following',
  clickToStop: 'move the board to stop',
  mic: 'Microphone',
  camera: 'Camera',
  close: 'Close',
  joinTitle: 'Join live session',
  join: 'Join',
  hostLeftNote: 'The board keeps syncing between everyone still here, even after the host leaves.',
  broughtToHost: 'The host brought you to their view',
  youWereRemoved: 'The host removed you from the session',
  connectFailedHint: "Couldn't connect to some people. Strict networks may need a TURN server (Share → Connection settings).",
  roomFull: 'This session is full',
  mediaDenied: 'Microphone or camera access was denied',
  sameBrowserNote: 'Testing alone? Open the link in a private window: tabs in the same browser count as the same person.',
};

const ar: typeof en = {
  appName: 'لوحة',
  tagline: 'سبورة مجانية وخاصة. لوحاتك تبقى على جهازك.',
  newBoard: 'لوحة جديدة',
  openFile: 'فتح ملف…',
  myBoards: 'لوحاتي',
  noBoards: 'لا توجد لوحات بعد. أنشئ لوحة للبدء.',
  untitled: 'لوحة بدون عنوان',
  delete: 'حذف',
  deleteBoardConfirm: 'حذف هذه اللوحة من هذا الجهاز؟',
  edited: 'آخر تعديل',
  home: 'كل اللوحات',
  select: 'تحديد (V)',
  hand: 'تحريك (H)',
  sticky: 'ملاحظة لاصقة (N)',
  rect: 'مستطيل (R)',
  ellipse: 'شكل بيضاوي (O)',
  diamond: 'معيّن (D)',
  text: 'نص (T)',
  arrow: 'سهم (A)',
  line: 'خط (L)',
  pen: 'قلم (P)',
  eraser: 'ممحاة (E)',
  frame: 'إطار (F)',
  image: 'صورة (I)',
  menu: 'القائمة',
  save: 'حفظ على الجهاز',
  saveAs: 'حفظ باسم…',
  open: 'فتح من الجهاز',
  exportPng: 'تصدير PNG',
  exportSvg: 'تصدير SVG',
  exportPdf: 'تصدير PDF',
  exportJson: 'تصدير JSON',
  language: 'English',
  undo: 'تراجع (Ctrl+Z)',
  redo: 'إعادة (Ctrl+Shift+Z)',
  zoomIn: 'تكبير',
  zoomOut: 'تصغير',
  zoomFit: 'ملاءمة الشاشة (Shift+1)',
  saved: 'تم الحفظ',
  savedToFile: 'تم الحفظ في الملف',
  shortcuts: 'اختصارات لوحة المفاتيح',
  fill: 'التعبئة',
  stroke: 'الحدود',
  textColor: 'النص',
  fontSize: 'الحجم',
  duplicate: 'تكرار (Ctrl+D)',
  bringFront: 'إحضار للأمام (])',
  sendBack: 'إرسال للخلف ([)',
  arrowStart: 'رأس سهم في البداية',
  arrowEnd: 'رأس سهم في النهاية',
  lock: 'قفل',
  unlock: 'فتح القفل',
  frameName: 'إطار',
  emptyHint: 'اختر أداة من الجانب، أو انقر مرتين على اللوحة لإضافة ملاحظة لاصقة.',
  invalidFile: 'هذا الملف ليس لوحة صالحة.',
  thickness: 'السُمك',
  guest: 'ضيف',
  share: 'مشاركة',
  liveSession: 'جلسة مباشرة',
  startSessionTitle: 'تعاون مباشر',
  startSessionDesc: 'ابدأ جلسة من جهاز إلى جهاز وأرسل الرابط. يتصل الجميع مباشرة دون المرور بأي خادم، والرابط يحمل مفتاح التشفير، لذا شاركه فقط مع من تثق بهم.',
  yourName: 'اسمك',
  startSession: 'بدء الجلسة',
  inviteLink: 'رابط الدعوة',
  copy: 'نسخ',
  copied: 'تم نسخ الرابط',
  guestsCanEdit: 'يمكن للمنضمّين التعديل',
  bringEveryone: 'إحضار الجميع إلى عرضي',
  participants: 'الموجودون الآن',
  you: 'أنت',
  host: 'المضيف',
  canEdit: 'يمكنه التعديل',
  viewOnly: 'عرض فقط',
  follow: 'متابعة',
  unfollow: 'إيقاف المتابعة',
  removeUser: 'إزالة من الجلسة',
  stopSession: 'إنهاء جلستي',
  leaveSession: 'مغادرة الجلسة',
  showCursors: 'إظهار المؤشرات',
  advanced: 'إعدادات الاتصال (TURN)',
  turnHelp: 'مطلوب فقط إذا تعذّر الاتصال، مثلاً في شبكات العمل أو المدارس المقيّدة. أدخل خادم TURN خاصاً بك أو خادماً مجانياً.',
  turnUrl: 'عنوان TURN (turn:host:port)',
  turnUser: 'اسم المستخدم',
  turnPass: 'كلمة المرور',
  apply: 'حفظ',
  connecting: 'جارٍ الاتصال…',
  waitingForPeers: 'بانتظار انضمام الآخرين…',
  following: 'تتابع',
  clickToStop: 'حرّك اللوحة للإيقاف',
  mic: 'الميكروفون',
  camera: 'الكاميرا',
  close: 'إغلاق',
  joinTitle: 'الانضمام إلى جلسة مباشرة',
  join: 'انضمام',
  hostLeftNote: 'تستمر اللوحة بالمزامنة بين الموجودين حتى بعد مغادرة المضيف.',
  broughtToHost: 'نقلك المضيف إلى عرضه',
  youWereRemoved: 'أزالك المضيف من الجلسة',
  connectFailedHint: 'تعذّر الاتصال ببعض الأشخاص. قد تحتاج الشبكات المقيّدة إلى خادم TURN (مشاركة ← إعدادات الاتصال).',
  roomFull: 'هذه الجلسة ممتلئة',
  mediaDenied: 'تم رفض الوصول إلى الميكروفون أو الكاميرا',
  sameBrowserNote: 'تجرّب وحدك؟ افتح الرابط في نافذة خاصة: علامات التبويب في المتصفح نفسه تُعدّ الشخص نفسه.',
};

export type TKey = keyof typeof en;
const dicts: Record<Lang, typeof en> = { en, ar };

function initialLang(): Lang {
  const saved = localStorage.getItem('lawha.lang');
  if (saved === 'ar' || saved === 'en') return saved;
  return navigator.language?.startsWith('ar') ? 'ar' : 'en';
}

function applyDir(lang: Lang) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

interface LangState {
  lang: Lang;
  setLang: (l: Lang) => void;
}

export const useLang = create<LangState>((set) => {
  const lang = initialLang();
  applyDir(lang);
  return {
    lang,
    setLang: (l) => {
      localStorage.setItem('lawha.lang', l);
      applyDir(l);
      set({ lang: l });
    },
  };
});

export function useT() {
  const lang = useLang((s) => s.lang);
  return (k: TKey) => dicts[lang][k];
}

export function t(k: TKey) {
  return dicts[useLang.getState().lang][k];
}

/** True when text starts with a right-to-left character (Arabic, Hebrew, …). */
export function isRTL(text: string | undefined) {
  if (!text) return useLang.getState().lang === 'ar';
  const m = text.match(/[\p{L}]/u);
  return !!m && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(m[0]);
}
