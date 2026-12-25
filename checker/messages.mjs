// What a finding says beyond its rule. The rule's title and fix come from rulebook/rules.json; only the facts of this one failure are worded here.
// rules lists the rules whose findings use the wording, for the rulebook pages; {name} marks a value filled in from the finding's detail.
export const FINDING_WORDS = {
  'info-missing': {
    rules: ['WR-01'],
    en: 'widget.json is missing or cannot be read as JSON.',
    ar: 'ملف widget.json غير موجود أو لا يمكن قراءته بصيغة JSON.',
  },
  'field-missing': {
    rules: ['WR-01', 'WR-07'],
    en: 'The field "{path}" is missing.',
    ar: 'الحقل "{path}" ناقص.',
  },
  'field-invalid': {
    rules: ['WR-01', 'WR-07'],
    en: 'The field "{path}" has a value that is not allowed.',
    ar: 'قيمة الحقل "{path}" غير مسموح بها.',
  },
  'field-unknown': {
    rules: ['WR-01', 'WR-07'],
    en: 'The field "{path}" is not one the info file has.',
    ar: 'الحقل "{path}" ليس من حقول ملف المعلومات.',
  },
  'storage-own-no-address': {
    rules: ['WR-07'],
    en: 'Storage is "own", but no outside address is declared for it.',
    ar: 'طريقة الحفظ "own" لكن لم يُعلَن أي عنوان خارجي لها.',
  },
  'entry-missing': {
    rules: ['WR-02'],
    en: 'The entry file "{entry}" named in widget.json was not found.',
    ar: 'ملف التشغيل "{entry}" المذكور في widget.json غير موجود.',
  },
  'not-single-file': {
    rules: ['WR-02'],
    en: 'The build wrote {count} files ({names}); the widget must be one file.',
    ar: 'أنتج البناء {count} ملفات ({names})، والمطلوب أن تكون البطاقة ملفًا واحدًا.',
  },
  'embedded-line-missing': {
    rules: ['WR-02'],
    en: 'The first line of the built file is missing or is not `/*! fnx-widget <json> */` with valid JSON.',
    ar: 'السطر الأول من الملف المبني غير موجود أو ليس بالصيغة `/*! fnx-widget <json> */` مع JSON صحيح.',
  },
  'embedded-line-differs': {
    rules: ['WR-02'],
    en: 'The first line of the built file does not match {file}.',
    ar: 'السطر الأول من الملف المبني لا يطابق {file}.',
  },
  'words-file-missing': {
    rules: ['WR-03'],
    en: 'The file "{file}" is missing or cannot be read as JSON.',
    ar: 'الملف "{file}" غير موجود أو لا يمكن قراءته بصيغة JSON.',
  },
  'words-key-missing-ar': {
    rules: ['WR-03'],
    en: 'The key "{key}" is in words/en.json but missing or empty in words/ar.json.',
    ar: 'المفتاح "{key}" موجود في words/en.json لكنه ناقص أو فارغ في words/ar.json.',
  },
  'words-key-extra-ar': {
    rules: ['WR-03'],
    en: 'The key "{key}" is in words/ar.json but not in words/en.json. This does not fail.',
    ar: 'المفتاح "{key}" موجود في words/ar.json وليس في words/en.json. هذا لا يُفشل الفحص.',
  },
  'repo-file-missing': {
    rules: ['WR-04'],
    en: 'The file "{file}" is missing.',
    ar: 'الملف "{file}" غير موجود.',
  },
  'icon-not-svg': {
    rules: ['WR-04'],
    en: 'icon.svg is not an SVG picture.',
    ar: 'الملف icon.svg ليس صورة SVG.',
  },
  'icon-too-big': {
    rules: ['WR-04'],
    en: 'icon.svg is {bytes} bytes; an icon may be at most {limit} bytes.',
    ar: 'حجم icon.svg هو {bytes} بايت، والحد الأقصى للأيقونة {limit} بايت.',
  },
  'icon-active-content': {
    rules: ['WR-04'],
    en: 'icon.svg contains "{part}". An icon must be a plain picture: no script, no foreignObject, no event attributes and no address outside the file.',
    ar: 'يحتوي icon.svg على "{part}". يجب أن تكون الأيقونة صورة بسيطة: بلا سكربت ولا foreignObject ولا سمات أحداث ولا عناوين خارج الملف.',
  },
  'license-not-mit': {
    rules: ['WR-04'],
    en: 'LICENSE is not the MIT text.',
    ar: 'الملف LICENSE ليس نص ترخيص MIT.',
  },
  'lock-missing': {
    rules: ['WR-05'],
    en: 'package.json lists packages, but there is no package-lock.json, pnpm-lock.yaml or yarn.lock.',
    ar: 'ملف package.json يذكر حزمًا لكن لا يوجد package-lock.json ولا pnpm-lock.yaml ولا yarn.lock.',
  },
  'lock-two': {
    rules: ['WR-05'],
    en: 'The widget folder has more than one of package-lock.json, pnpm-lock.yaml and yarn.lock.',
    ar: 'في مجلد البطاقة أكثر من ملف قفل من package-lock.json وpnpm-lock.yaml وyarn.lock.',
  },
  'lock-invalid': {
    rules: ['WR-05'],
    en: 'package.json or the lock file cannot be read.',
    ar: 'تعذّرت قراءة ملف package.json أو ملف القفل.',
  },
  'lock-no-fingerprint': {
    rules: ['WR-05'],
    en: 'The lock file has a package without a recorded fingerprint (integrity).',
    ar: 'في ملف القفل حزمة بلا بصمة (integrity) مسجّلة.',
  },
  'size-over': {
    rules: ['WR-06'],
    en: 'The widget downloads {bytes} bytes compressed when it opens; the limit is {limit}.',
    ar: 'تنزّل البطاقة {bytes} بايت بعد الضغط عند فتحها، والحد الأقصى {limit}.',
  },
  'size-unknown': {
    rules: ['WR-06'],
    en: 'The browser does not tell the size of {count} downloaded file(s), so they are not counted in the size: {addresses}',
    ar: 'لا يُبلغ المتصفح بحجم {count} من الملفات المنزَّلة، فلم تُحتسب في الحجم: {addresses}',
  },
  'downloads-too-many': {
    rules: ['WR-06'],
    en: 'The widget made {count} more downloads than the {limit} the check measures, so its size cannot be confirmed. Load fewer files when it opens.',
    ar: 'أجرت البطاقة {count} تنزيلًا فوق الحد الذي يقيسه الفحص وهو {limit}، فتعذّر التأكد من حجمها. قلّل عدد الملفات التي تنزّلها عند فتحها.',
  },
  'download-too-big': {
    rules: ['WR-06'],
    en: 'The file {address} is larger than 20 MB uncompressed, so the check cannot measure it. Load a smaller file.',
    ar: 'الملف {address} أكبر من 20 ميغابايت دون ضغط، فلا يستطيع الفحص قياسه. نزّل ملفًا أصغر.',
  },
  'origin-refused': {
    rules: ['WR-16'],
    en: 'The request to {address} failed inside the sealed frame, which sends "Origin: null". The service must allow it with Access-Control-Allow-Origin: * or null.',
    ar: 'فشل الطلب إلى {address} داخل الإطار المعزول الذي يرسل الترويسة "Origin: null". على الخدمة أن تسمح بذلك بالترويسة Access-Control-Allow-Origin: * أو null.',
  },
  'address-undeclared': {
    rules: ['WR-07'],
    en: 'The widget contacted {address}, which is not declared in widget.json.',
    ar: 'اتصلت البطاقة بالعنوان {address} وهو غير معلن في widget.json.',
  },
  'load-error': {
    rules: ['WR-08'],
    en: 'The widget raised an error while opening: {error}',
    ar: 'حدث خطأ أثناء فتح البطاقة: {error}',
  },
  'frame-navigated': {
    rules: ['WR-07'],
    en: 'The widget moved its own frame to another address. The browser rule cannot stop that, and it sends data out of the frame.',
    ar: 'نقلت البطاقة إطارها إلى عنوان آخر. لا تستطيع قاعدة المتصفح منع ذلك، وبه تخرج البيانات من الإطار.',
  },
  'code-navigates': {
    rules: ['WR-07'],
    en: 'The widget declares no outside address, but its code contains: {found}. That can move the frame to another address and send out what the widget knows.',
    ar: 'لم تُعلن البطاقة أي عنوان خارجي، لكن في شيفرتها: {found}. وقد ينقل ذلك الإطار إلى عنوان آخر ويُخرج ما تعرفه البطاقة.',
  },
  'code-blocked': {
    rules: ['WR-07'],
    en: "The widget's code contains: {found}. The homepage's frame allows scripts only, so this does nothing there. Instead: save from a button's click and from Enter in the field (a keydown listener), with no form submit; show a message or a two-button question inside the card instead of alert, confirm or prompt; keep settings with the \"fnx:save\" message instead of storage or cookies; to give the user a file, show its text in the card.",
    ar: 'في شيفرة البطاقة: {found}. إطار الصفحة الرئيسية يسمح بالسكربتات فقط، فلا يعمل ذلك هناك. استعمل بدلًا منه: الحفظ من نقر زر ومن ضغط Enter في الحقل (مستمع keydown) دون إرسال نموذج؛ وعرض رسالة أو سؤال بزرّين داخل البطاقة بدل alert وconfirm وprompt؛ وحفظ الإعدادات برسالة "fnx:save" بدل التخزين أو ملفات تعريف الارتباط؛ ولإعطاء المستخدم ملفًا اعرض نصه داخل البطاقة.',
  },
  'code-prefetch': {
    rules: ['WR-07'],
    en: 'The widget declares no outside address, but its code contains a dns-prefetch or preconnect link, which opens a connection to an address the frame does not list.',
    ar: 'لم تُعلن البطاقة أي عنوان خارجي، لكن في شيفرتها رابط dns-prefetch أو preconnect، وهو يفتح اتصالًا بعنوان لا يظهر في قائمة الإطار.',
  },
  'webrtc-used': {
    rules: ['WR-07'],
    en: 'The widget tried to use WebRTC (RTCPeerConnection or RTCDataChannel), which can send data to any address and is not allowed. The frame blocks it.',
    ar: 'حاولت البطاقة استعمال WebRTC (RTCPeerConnection أو RTCDataChannel) وهو يستطيع إرسال البيانات إلى أي عنوان وغير مسموح به. ويحجبه الإطار.',
  },
  'nested-frame': {
    rules: ['WR-07'],
    en: 'The widget tried to make a nested frame (iframe, frame, object or embed). A nested frame is not allowed: it could reach WebRTC, which sends data to any address. The frame blocks it.',
    ar: 'حاولت البطاقة إنشاء إطار متداخل (iframe أو frame أو object أو embed) وهو غير مسموح به، إذ قد يوصل إلى WebRTC الذي يرسل البيانات إلى أي عنوان. ويحجبه الإطار.',
  },
  'message-unlisted': {
    rules: ['WR-13'],
    en: 'The widget sent a message of type "{type}", which is not in the message list.',
    ar: 'أرسلت البطاقة رسالة من النوع "{type}" وهو غير مذكور في قائمة الرسائل.',
  },
  'version-not-raised': {
    rules: ['WR-11'],
    en: 'The version {version} is not higher than {highest}, the highest version the store has for this widget.',
    ar: 'الإصدار {version} ليس أعلى من {highest} وهو أعلى إصدار في المتجر لهذه البطاقة.',
  },
  'audit-critical': {
    rules: ['WR-12'],
    en: 'The package "{package}" has a critical problem.',
    ar: 'في الحزمة "{package}" مشكلة حرجة.',
  },
  'skipped-pr': {
    rules: [],
    en: 'Checked when you open the pull request.',
    ar: 'يُفحص عند فتح طلب الدمج (pull request).',
  },
  'skipped-load': {
    rules: [],
    en: 'Checked when the widget is opened in the frame; nothing was reported to this run.',
    ar: 'يُفحص عند فتح البطاقة داخل الإطار، ولم يصل إلى هذا الفحص ما يلزم لذلك.',
  },
};

export const LEVEL_WORDS = {
  fail: { en: 'Fails', ar: 'يفشل' },
  note: { en: 'Note', ar: 'ملاحظة' },
  skipped: { en: 'Not checked here', ar: 'لم يُفحص هنا' },
};

export function fill(template, detail) {
  return template.replace(/\{(\w+)\}/g, (_, name) => String(detail?.[name] ?? ''));
}
