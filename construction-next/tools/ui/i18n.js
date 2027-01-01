// The operator tools are plain HTML on purpose (no bundle, strict CSP). Rather than duplicate each
// page three times, every Dari sentence is listed once here and swapped in place when the reader
// picks Pashto or English in the header. Sentences the scripts build are translated with `ts()`.

const TABLE = {
  'دفتر مجوز | بنیاد': ['د جواز دفتر | بنیاد', 'Licence desk | Bonyaad'],
  بنیاد: ['بنیاد', 'Bonyaad'],
  'ابزار کارفرما · دفتر مجوز': ['د کارفرما وسیله · د جواز دفتر', 'Operator tool · Licence desk'],
  '● فقط روی همین دستگاه': ['● یوازې په همدې وسیله', '● This device only'],
  'ابزار ۰۱ · کلید، صدور و تمدید': ['وسیله ۰۱ · کیلي، صادرول او نوي کول', 'Tool 01 · Key, issue and renew'],
  'دفتر مجوز بنیاد': ['د بنیاد جواز دفتر', 'Bonyaad licence desk'],
  'جفت کلید ناشر را بسازید یا بازیابی کنید، مجوز هر نصب را به Machine Key همان دستگاه پیوند دهید و فایل یا متن امضاشده بگیرید.':
    [
      'د خپرونکي کیلي جوړه یا بیا راوړه، د هر نصب جواز دې وسیلې Machine Key ته وتړه او لاسلیک شوی فایل یا متن ترلاسه کړه.',
      'Create or restore the publisher key pair, bind each installation licence to that machine key, and get the signed file or text.',
    ],
  'دفتر خصوصی': ['شخصي دفتر', 'Private desk'],
  'باز کردن دفتر': ['دفتر پرانیستل', 'Unlock the desk'],
  'ساخت دفتر امضا': ['د لاسلیک دفتر جوړول', 'Create the signing desk'],
  'ایجاد دفتر امضا': ['د لاسلیک دفتر جوړول', 'Create the signing desk'],
  'دفتر قفل است': ['دفتر قفل دی', 'The desk is locked'],
  'عبارت محافظ دفتر': ['د دفتر محافظ عبارت', 'Desk passphrase'],
  'تکرار عبارت محافظ': ['د محافظ عبارت تکرار', 'Repeat the passphrase'],
  'عبارت محافظ دفتر را وارد کنید.': ['د دفتر محافظ عبارت ولیکه.', 'Enter the desk passphrase.'],
  'یک عبارت منحصربه‌فرد حداقل ۱۶ کاراکتری وارد کنید. این عبارت قابل بازیابی نیست.': [
    'لږ تر لږه ۱۶ توري ځانګړې عبارت ولیکه. دا عبارت بیا نه شي راوړل کېدلی.',
    'Choose a unique passphrase of at least 16 characters. It cannot be recovered.',
  ],
  'فقط کلید عمومی و فایل مجوز را بفرستید. کلید خصوصی و دفتر مجوز نباید در اختیار مشتری باشند.': [
    'یوازې عامه کیلي او د جواز فایل ولېږه. خصوصي کیلي او د جواز دفتر باید د پیریدونکي په لاس کې نه وي.',
    'Send only the public key and the licence file. The private key and the licence desk must never reach the customer.',
  ],
  'اثر انگشت کلید امضا': ['د لاسلیک کیلي اثر انگشت', 'Signing key fingerprint'],
  'کلید عمومی (public.pem)': ['عامه کیلي (public.pem)', 'Public key (public.pem)'],
  'قفل دفتر': ['دفتر قفل کړه', 'Lock the desk'],
  'دفتر نصب‌ها': ['د نصبونو دفتر', 'Installations'],
  مجوزها: ['جوازونه', 'Licences'],
  تازه‌سازی: ['تازه کول', 'Refresh'],
  جست‌وجو: ['لټون', 'Search'],
  'مشتری / دستگاه': ['پیریدونکی / وسیله', 'Customer / device'],
  'ختم قرارداد': ['د قرارداد پای', 'Lease ends'],
  وضعیت: ['حالت', 'Status'],
  عملیات: ['عملیات', 'Actions'],
  'هنوز مجوزی در این فهرست نیست.': ['تر اوسه په دې لیست کې جواز نشته.', 'No licence in this list yet.'],
  'مشخصات مجوز': ['د جواز مشخصات', 'Licence details'],
  'مجوز تازه': ['نوی جواز', 'New licence'],
  'ویرایش مجوز': ['جواز سمون', 'Edit licence'],
  'فرم تازه': ['نوی فورم', 'New form'],
  'نام مشتری / محل نصب': ['د پیریدونکي نوم / د نصب ځای', 'Customer / installation name'],
  'دفتر مرکزی کابل': ['د کابل مرکزي دفتر', 'Kabul head office'],
  'ختم قرارداد به وقت کابل': ['د قرارداد پای د کابل په وخت', 'Lease end in Kabul time'],
  'صدور فایل با امکان تمدید خودکار': [
    'د اتومات نوي کولو سره فایل صادرول',
    'Issue the file with automatic renewal',
  ],
  'لغو مجوز': ['جواز لغوه کول', 'Revoke the licence'],
  'هر فایل حداکثر ۲۴ ساعت از زمان صدور اعتبار دارد؛ تاریخ بالا سقف قرارداد است، نه اعتبار یک فایل.': [
    'هر فایل تر ۲۴ ساعتونو پورې اعتبار لري؛ پورتنی نېټه د قرارداد سقف دی، نه د یوه فایل اعتبار.',
    'Each file stays valid for at most 24 hours; the date above is the lease ceiling, not a single file.',
  ],
  'ذخیرهٔ مجوز': ['جواز خوندي کړه', 'Save licence'],
  'متن مجوز برای ارسال': ['د لېږلو لپاره د جواز متن', 'Licence text to send'],
  'متن امضاشده (برای مشتری بفرستید یا کاپی کنید)': [
    'لاسلیک شوی متن (پیریدونکي ته یې ولېږه یا کاپي یې کړه)',
    'Signed text (send it to the customer or copy it)',
  ],
  'کاپی متن': ['متن کاپي کړه', 'Copy text'],
  'دریافت فایل .json': ['د .json فایل ترلاسه کول', 'Download the .json file'],
  'دریافت فایل مجوز': ['د جواز فایل ترلاسه کول', 'Download the licence file'],
  'کاپی خودکار کار نکرد؛ متن را انتخاب کنید و با Ctrl+C کاپی کنید.': [
    'اتومات کاپي ونه شوه؛ متن وټاکه او په Ctrl+C یې کاپي کړه.',
    'Automatic copy failed; select the text and press Ctrl+C.',
  ],
  'متن مجوز کاپی شد؛ آن را برای مسئول همان نصب بفرستید.': [
    'د جواز متن کاپي شو؛ همدې نصب ته یې ولېږه.',
    'Licence text copied; send it to the person who runs that installation.',
  ],
  'کاپی خودکار ممکن نشد؛ متن انتخاب شد، با Ctrl+C کاپی کنید.': [
    'اتومات کاپي ونه شوه؛ متن وټاکل شو، په Ctrl+C یې کاپي کړه.',
    'Automatic copy is not available; the text is selected, press Ctrl+C.',
  ],
  'مدیریت جفت کلید': ['د کیلي جوړې مدیریت', 'Key management'],
  'کلید، آرشیو و بازیابی': ['کیلي، ارشیف او بیا راوړل', 'Key, archive and restore'],
  'آرشیو کلید شامل فایل رمزگذاری‌شدهٔ امضا، کلید عمومی و دفتر مجوزهاست؛ بدون عبارت محافظ قابل استفاده نیست. آن را جدا از عبارت محافظ و در جای امن نگه دارید.':
    [
      'ارشیف کوډ شوې د لاسلیک کیلي، عامه کیلي او د جوازونو دفتر لري؛ پرته له محافظ عبارت کارول نه شي کېدلی. له عبارت څخه جلا او په خوندي ځای کې یې وساته.',
      'The key archive holds the encrypted signing key, the public key and the licence desk; it is useless without the passphrase. Keep it apart from the passphrase, in a safe place.',
    ],
  'آرشیو کلید': ['د کیلي ارشیف', 'Key archive'],
  'آرشیو شامل کلید رمزشده و دفتر مجوزهاست.': [
    'ارشیف کوډ شوې کیلي او د جوازونو دفتر لري.',
    'The archive holds the encrypted key and the licence desk.',
  ],
  'دریافت آرشیو کلید': ['د کیلي ارشیف ترلاسه کړه', 'Download the key archive'],
  'بازگردانی از فایل…': ['له فایل څخه بیا راوړل…', 'Restore from a file…'],
  'آزمون امضا و تأیید': ['د لاسلیک او تایید ازموینه', 'Test signature and verification'],
  'اثر انگشت داخل فایل': ['په فایل کې اثر انگشت', 'Fingerprint inside the file'],
  'اثر انگشت بالا را عیناً بنویسید': ['پورتنی اثر انگشت عیناً ولیکه', 'Type the fingerprint above exactly'],
  'عبارت محافظ همان کلید': ['د همدې کیلي محافظ عبارت', 'Passphrase of that same key'],
  'در این پوشه کلید دیگری وجود دارد. پیش از جایگزینی، از آن آرشیو بگیرید؛ بدون کلید قبلی مجوزهای آن دفتر دیگر تمدید نمی‌شوند.':
    [
      'په دې پوښه کې بله کیلي ده. له بدلولو مخکې ترې ارشیف واخله؛ پرته له پخوانۍ کیلي د هغه دفتر جوازونه نور نه نوي کېږي.',
      'Another key already exists here. Archive it before replacing: without the old key, that desk can no longer renew its licences.',
    ],
  'کلید موجود در این پوشه را جایگزین کن (از قبلی پشتیبان گرفته‌ام)': [
    'په دې پوښه کې کیلي بدله کړه (له پخوانۍ مې بیک اپ اخیستی)',
    'Replace the key in this folder (I have backed up the old one)',
  ],
  'بازیابی کلید': ['کیلي بیا راوړه', 'Restore the key'],
  لغو: ['لغوه', 'Cancel'],
  'کلید نصب‌کننده': ['د نصبونکي کیلي', 'Installer key'],
  'publisher.pem در مخزن': ['publisher.pem په مخزن کې', 'publisher.pem in the repository'],
  'بستهٔ نصب و سرور، همین کلید عمومی را برای بررسی مجوزها می‌خوانند. با این دکمه فایل داخل مخزن (construction-next/publisher.pem) با کلید همین دفتر نوشته می‌شود تا ساخت بعدی همان کلید را داشته باشد.':
    [
      'نصب بسته او سرور همدا عامه کیلي د جوازونو د کتلو لپاره لولي. په دې تڼۍ سره د مخزن فایل (construction-next/publisher.pem) د همدې دفتر په کیلي لیکل کېږي، تر څو بله جوړونه همدا کیلي ولري.',
      'The installer and the server read this public key to verify licences. This button writes the repository file (construction-next/publisher.pem) with this desk key, so the next build carries the same key.',
    ],
  'اثر انگشت publisher.pem فعلی': ['د اوسني publisher.pem اثر انگشت', 'Current publisher.pem fingerprint'],
  'publisher.pem موجود نیست': ['publisher.pem نشته', 'publisher.pem is missing'],
  'نوشتن publisher.pem در مخزن': [
    'publisher.pem په مخزن کې لیکل',
    'Write publisher.pem into the repository',
  ],
  'آزمون با publisher.pem': ['د publisher.pem سره ازموینه', 'Test with publisher.pem'],
  'اثر انگشت publisher.pem با کلید این دفتر یکی نیست؛ نصب‌هایی که با آن ساخته شوند مجوز این دفتر را نمی‌پذیرند.':
    [
      'د publisher.pem اثر انگشت له دې دفتر سره نه سیالي کوي؛ هغه نصبونه چې په هغه جوړ شي د دې دفتر جواز نه مني.',
      'The publisher.pem fingerprint does not match this desk; installations built with it reject this desk’s licence.',
    ],
  'اثر لغو روی نصب قطع از شبکه حداکثر تا مهلت فایل امضاشدهٔ قبلی به‌تعویق می‌افتد. فایل آرشیو کلید و عبارت محافظ را هرگز با هم و هرگز نزد مشتری نگه ندارید.':
    [
      'د لغو اثر پر بې‌شبکه نصب تر پخواني لاسلیک شوي فایل مودې پورې ځنډېږي. د کیلي ارشیف او محافظ عبارت هېڅکله یو ځای او هېڅکله د پیریدونکي سره مه ساتئ.',
      'A revoked licence keeps an offline installation running until the previous signed file expires. Never keep the key archive and the passphrase together, and never hand them to the customer.',
    ],
  'نام مشتری یا Machine Key': ['د پیریدونکي نوم یا Machine Key', 'Customer name or machine key'],
  'آماده‌سازی داده | بنیاد': ['د معلوماتو چمتو کول | بنیاد', 'Data preparation | Bonyaad'],
  'ابزارهای نگهداری': ['د ساتنې وسیلې', 'Maintenance tools'],
  'ابزار ۰۲ / تحویل و دیتابیس نمونه': [
    'وسیله ۰۲ / سپارل او د نمونې ډیټابیس',
    'Tool 02 / Handover and demo database',
  ],
  'آماده‌سازی داده': ['د معلوماتو چمتو کول', 'Data preparation'],
  'هدفِ محلی را بررسی کنید؛ دادهٔ دفتر واقعی و فضای دمو هرگز با هم ترکیب نمی‌شوند. بررسی، هیچ چیزی را پاک نمی‌کند؛ پاک‌سازی فقط پس از پیش‌نمایش و تأیید انجام می‌شود.':
    [
      'محلي هدف وګوره؛ د اصلي دفتر معلومات او ډیمو ځای هېڅکله نه ګډېږي. کتنه هېڅ نه پاکوي؛ پاکول یوازې له مخکتنې او تایید وروسته کېږي.',
      'Inspect the local target; real office data and the demo space are never mixed. Inspecting deletes nothing — cleaning only happens after a preview and a confirmation.',
    ],
  'مرحله ۱ / انتخاب': ['پړاو ۱ / ټاکل', 'Step 1 / Choose'],
  'هدف و عملیات': ['هدف او عملیات', 'Target and operation'],
  'دیتابیس دفتر (نصب‌شده)': ['د دفتر ډیټابیس (نصب شوی)', 'Office database (installed)'],
  'دیتابیس دمو': ['ډیمو ډیټابیس', 'Demo database'],
  'بررسی هر دو دیتابیس': ['دواړه ډیټابیسونه وګوره', 'Inspect both databases'],
  'انتخاب کنید…': ['وټاکه…', 'Choose…'],
  'دفتر محلی خالی برای تحویل': ['سپارلو لپاره تش محلي دفتر', 'Empty local office for handover'],
  'نصب دوبارهٔ دادهٔ نمونه در دمو': ['په ډیمو کې د نمونې معلومات بیا نصبول', 'Reinstall demo data'],
  'حذف دادهٔ نمونه از دمو': ['له ډیمو نمونې معلومات حذف کړه', 'Remove demo data'],
  'ساخت دمو از صفر': ['له سفر څخه ډیمو جوړول', 'Build the demo from scratch'],
  'مسیر کامل دیتابیس بنیاد': ['د بنیاد ډیټابیس بشپړ مسیر', 'Full path of the Bonyaad database'],
  'مسیر ثابت دمو': ['د ډیمو ثابت مسیر', 'Fixed demo path'],
  'پوشهٔ پشتیبان': ['د بیک اپ پوښه', 'Backup folder'],
  'کلید عمومی نصب (publisher.pem)': [
    'د نصب عامه کیلي (publisher.pem)',
    'Installer public key (publisher.pem)',
  ],
  'قبل از بررسی، برنامهٔ فعال روی همین دیتابیس را کاملاً ببندید. این ابزار به PostgreSQL شبکه‌ای یا PHP قدیمی وصل نمی‌شود.':
    [
      'له کتنې مخکې پر همدې ډیټابیس فعاله برنامه بشپړه بنده کړه. دا وسیله شبکې PostgreSQL یا زاړه PHP ته نه نښلېږي.',
      'Close the running app on this database first. This tool never connects to a networked PostgreSQL or an old PHP app.',
    ],
  'بررسی هدف': ['هدف وګوره', 'Inspect target'],
  'مرحله ۲ / بازبینی و تأیید': ['پړاو ۲ / کتنه او تایید', 'Step 2 / Review and confirm'],
  'پیش‌نمایش عملیات': ['د عملیات مخکتنه', 'Operation preview'],
  'هنوز هدفی بررسی نشده است. بررسی، چیزی را پاک نمی‌کند.': [
    'تر اوسه هدف نه دی کتل شوی. کتنه هېڅ نه پاکوي.',
    'No target inspected yet. Inspecting deletes nothing.',
  ],
  'مسیر نهایی عملیات': ['د عملیات وروستی مسیر', 'Final operation path'],
  'مسیر را بررسی کردم و اجازهٔ پاک‌سازی این هدف را دارم.': [
    'مسیر مې کتلی او د دې هدف د پاکولو اجازه لرم.',
    'I reviewed the path and I am allowed to clean this target.',
  ],
  'این عبارت را عیناً بنویسید:': ['دا عبارت عیناً ولیکه:', 'Type this phrase exactly:'],
  'تأیید عملیات': ['عملیات تایید کړه', 'Confirm the operation'],
  'ابزار ۰۳ / توقف و اجرای دوباره': ['وسیله ۰۳ / ودول او بیا چلول', 'Tool 03 / Stop and restart'],
  'توقف و اجرای دوبارهٔ دیتابیس': ['د ډیټابیس ودول او بیا چلول', 'Stop and restart the database'],
  'برنامهٔ نصب‌شده خودش دیتابیس را با یک سرویس داخلی (پروسهٔ Node) باز می‌کند. «توقف» همان بستن آن سرویس است؛ «اجرای دوباره» با بازکردن دوبارهٔ بنیاد انجام می‌شود و هیچ داده‌ای پاک نمی‌شود.':
    [
      'نصب شوې برنامه ډیټابیس په داخلي خدمت (Node پروسه) پرانیزي. «ودول» همدا خدمت بندول دی؛ «بیا چلول» د بنیاد په بیا پرانیستلو کېږي او هېڅ معلومات نه پاکېږي.',
      'The installed app opens the database through an internal Node service. Stopping closes that service; restarting means opening Bonyaad again, and no data is lost.',
    ],
  'مسیر کامل دیتابیس دفتر': ['د دفتر ډیټابیس بشپړ مسیر', 'Full path of the office database'],
  'وضعیت سرویس روی دیتابیس دفتر': ['د دفتر ډیټابیس پر خدمت حالت', 'Service state on the office database'],
  'بررسی وضعیت سرویس': ['د خدمت حالت وګوره', 'Check the service'],
  'توقف برنامه (بستن مؤدبانه)': ['برنامه ودوه (په ادب بندول)', 'Stop the app (graceful)'],
  'توقف اجباری': ['جبري ودول', 'Force stop'],
  'آزادکردن قفل باقی‌مانده': ['پاتې قفل آزاد کړه', 'Release the leftover lock'],
  'اگر وضعیت مجوز آسیب دیده باشد («وضعیت محلی مجوز معتبر نیست»)': [
    'که د جواز حالت زیانمن شوی وي («د جواز محلي حالت معتبر نه دی»)',
    'If the licence state is damaged (“the local licence state is not valid”)',
  ],
  'وضعیت تاریخ/قفل مجوز بایگانی و بازنشانی می‌شود تا فایل مجوز تازه دوباره پذیرفته شود. دادهٔ دفتر دست نمی‌خورد. اول برنامه را ببندید.':
    [
      'د جواز نېټه/قفل ارشیف او بیا تنظیمېږي تر څو نوی جواز فایل بیا ومنل شي. د دفتر معلومات نه بدلېږي. لومړی برنامه بنده کړه.',
      'The licence date/lock state is archived and reset so a fresh licence file is accepted again. Office data is untouched. Close the app first.',
    ],
  'بازنشانی وضعیت مجوز': ['د جواز حالت بیا تنظیمول', 'Reset the licence state'],
  'برای اجرای دوباره در نصب ویندوز: میانبر بنیاد را باز کنید. در نسخهٔ سرویس محلی:': [
    'په وینډوز نصب کې د بیا چلولو لپاره: د بنیاد شارټ‌کټ پرانیزئ. په محلي خدمت نسخه کې:',
    'To restart a Windows installation, open the Bonyaad shortcut. In the local-service build:',
  ],
  نتیجه: ['پایله', 'Result'],
  'عملیات کامل شد': ['عملیات بشپړ شو', 'Operation complete'],
  'فایل پشتیبان تأییدشده؛ آن را در محل امن نگه دارید.': [
    'تایید شوی بیک اپ فایل؛ په خوندي ځای کې یې وساته.',
    'Verified backup file; keep it somewhere safe.',
  ],
  'فایل‌های مجوز، دفتر امضا و سیستم قبلی دست‌نخورده می‌مانند. این ابزار جایگزین سیاست نگهداری پشتیبان نیست.':
    [
      'د جواز فایلونه، د لاسلیک دفتر او پخوانی سیستم نه بدلېږي. دا وسیله د بیک اپ ساتنې پالیسي نه بدلوي.',
      'Licence files, the signing desk and the previous system stay untouched. This tool does not replace a backup policy.',
    ],
  // ── The licence manager's modern shell: hero steps, summary row and quick renewals ──
  'مراحل کار': ['د کار مرحلې', 'How it works'],
  'باز کردن دفتر با عبارت محافظ': ['دفتر په محافظ عبارت پرانیزه', 'Open the desk with its passphrase'],
  'ثبت مجوز یا ویرایش و تمدید آن': [
    'جواز ثبت یا سم کړه او نوی یې کړه',
    'Record a licence, or edit and renew one',
  ],
  'فرستادن فایل یا متن امضاشده': ['لاسلیک شوی فایل یا متن ولېږه', 'Send the signed file or text'],
  'خلاصهٔ مجوزها': ['د جوازونو لنډیز', 'Licences at a glance'],
  همه: ['ټول', 'Total'],
  'نزدیک به پایان': ['پای ته نږدې', 'Ending soon'],
  لغوشده: ['لغوه شوي', 'Revoked'],
  'تمدید سریع': ['ژر نوی کول', 'Quick renewal'],
  '+۳۰ روز': ['+۳۰ ورځې', '+30 days'],
  '+۹۰ روز': ['+۹۰ ورځې', '+90 days'],
  '+۱ سال': ['+۱ کال', '+1 year'],
  // Runtime messages the scripts print.
  معتبر: ['معتبر', 'Valid'],
  پایان‌یافته: ['پای ته رسیدلی', 'Expired'],
  آنلاین: ['آنلاین', 'Online'],
  دستی: ['لاسي', 'Manual'],
  ویرایش: ['سمون', 'Edit'],
  آزمون: ['ازموینه', 'Test'],
  'فایل مجوز': ['د جواز فایل', 'Licence file'],
  'متن مجوز': ['د جواز متن', 'Licence text'],
  'مجوزی مطابق جست‌وجو نیست.': ['لټون ته سم جواز نشته.', 'No licence matches the search.'],
  'هنوز مجوزی ثبت نشده است.': ['تر اوسه جواز نه دی ثبت شوی.', 'No licence recorded yet.'],
  'مجوز ذخیره شد؛ متن و فایل آن پایین فرم آماده است.': [
    'جواز خوندي شو؛ متن او فایل یې د فورم لاندې چمتو دي.',
    'Licence saved; its text and file are ready below the form.',
  ],
  'لغو در دفتر ثبت شد. نصب قطع از شبکه تا پایان فایل قبلی می‌تواند فعال بماند.': [
    'لغوه په دفتر کې ثبت شوه. بې‌شبکه نصب تر پخواني فایل پای پورې فعال پاتې کېدلی شي.',
    'Revocation recorded. An offline installation can stay active until its previous file expires.',
  ],
  'فایل امضاشده دریافت شد. آن را فقط به مسئول همان نصب بفرستید.': [
    'لاسلیک شوی فایل ترلاسه شو. یوازې همدې نصب ته یې ولېږه.',
    'Signed file downloaded. Send it only to the person running that installation.',
  ],
  'کلید عمومی (public.pem) دریافت شد؛ راز نیست و می‌توانید آن را با مشتری هم بفرستید.': [
    'عامه کیلي (public.pem) ترلاسه شوه؛ پټه نه ده او پیریدونکي ته یې هم لېږلی شئ.',
    'Public key downloaded; it is not secret and can be sent to the customer.',
  ],
  'پیکربندی نشده': ['نه دی تنظیم شوی', 'Not configured'],
  'هدف تأیید اولیه شد. پیش‌نمایش تا پنج دقیقه معتبر است.': [
    'هدف لومړنی تایید شو. مخکتنه تر پنځو دقیقو اعتبار لري.',
    'Target pre-checked. The preview is valid for five minutes.',
  ],
  'عملیات موفق شد. حالا می‌توانید بنیاد را روی همان مسیر باز کنید.': [
    'عملیات بریالی شو. اوس بنیاد پر همدې مسیر پرانیزئ.',
    'The operation succeeded. You can now open Bonyaad on that path.',
  ],
  'وضعیت خوانده شد.': ['حالت ولوستل شو.', 'State read.'],
  'مسیر دیتابیس دفتر را وارد کنید.': ['د دفتر ډیټابیس مسیر ولیکه.', 'Enter the office database path.'],
  'اول مسیر دیتابیس دفتر را وارد کنید.': [
    'لومړی د دفتر ډیټابیس مسیر ولیکه.',
    'Enter the office database path first.',
  ],
  'عملیات انجام نشد.': ['عملیات ترسره نه شو.', 'The operation did not complete.'],
  'دمو ساخته و ثبت شد. با npm run preview:demo باز می‌شود.': [
    'ډیمو جوړ او ثبت شو. په npm run preview:demo پرانیستل کېږي.',
    'The demo was built and recorded. Open it with npm run preview:demo.',
  ],
  'تکرار عبارت محافظ یکسان نیست.': [
    'د محافظ عبارت تکرار سره نه دی.',
    'The repeated passphrase does not match.',
  ],
  'Machine Key را کامل و بدون تغییر از مشتری کاپی کنید.': [
    'Machine Key بشپړ او بې بدلون له پیریدونکي کاپي کړه.',
    'Copy the machine key from the customer in full, unchanged.',
  ],
  'این تغییر بر دسترسی این مجوز اثر دارد. ذخیره شود؟': [
    'دا بدلون پر دې جواز اثر لري. خوندي یې کړو؟',
    'This change affects the licence access. Save it?',
  ],
  'برای آزمون، نخست یک مجوز معتبر ثبت کنید.': [
    'د ازموینې لپاره لومړی معتبر جواز ثبت کړه.',
    'Record a valid licence first to run the test.',
  ],
};

/** Collapses the whitespace that HTML formatting leaves between words. */
const norm = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * The product's name, as the page spells it.
 *
 * The table is keyed by whole sentences, so a renamed product would lose every sentence that carries
 * its name — the page would fall back to Dari because one word in a sentence changed. The page's own
 * name is therefore read from its wordmark and swapped back to the built-in word *before* the lookup,
 * and the answer is shown as the table has it: the header is the one place the product has to name
 * itself, and «آریا licence desk» would read like a sentence whose noun changed shape.
 *
 * `scripts/brand.ts` rewrites this file and the wordmark together, so a *permanent* rename changes
 * the constant below as well.
 */
const BUILT_IN = 'بنیاد';
const shownName = () => {
  const mark = document.querySelector('.brand b');
  const name = mark ? norm(mark.textContent) : BUILT_IN;
  return name && name !== BUILT_IN ? name : BUILT_IN;
};
const lookup = (text) => {
  const shown = shownName();
  const plain = norm(text);
  return TABLE[shown === BUILT_IN ? plain : plain.split(shown).join(BUILT_IN)];
};

export function ts(text) {
  const pick = pickIndex();
  if (pick < 1) return text;
  const hit = lookup(text);
  return hit ? hit[pick - 1] : text;
}

function pickIndex() {
  const l = document.documentElement.lang;
  return l.startsWith('en') ? 2 : l.startsWith('ps') ? 1 : 0;
}

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const sources = new WeakMap();

/** Rewrites the page in place; safe to call again when the language changes. */
const handled = new WeakSet();
const insideHandled = (node) => {
  for (let el = node.parentElement; el; el = el.parentElement) if (handled.has(el)) return true;
  return false;
};

export function translatePage(root = document.body) {
  const pick = pickIndex();
  // Whole sentences first: a sentence broken up by <b>/<code> inside one element is translated
  // as a unit, so its parts never end up glued together.
  for (const el of root.querySelectorAll('p, small, li, h1, h2, h3')) {
    // Never rewrite an element that carries other widgets (a count pill, a live state chip).
    if (el.querySelector('[id], [class]')) continue;
    if (!sources.has(el)) sources.set(el, { text: el.innerHTML });
    const saved = sources.get(el);
    const hit = lookup(el.textContent);
    if (!hit) continue;
    if (pick === 0) el.innerHTML = saved.text;
    else el.textContent = hit[pick - 1];
    handled.add(el);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!sources.has(node)) sources.set(node, node.nodeValue);
    if (insideHandled(node)) continue;
    const source = sources.get(node);
    const hit = lookup(source);
    if (!hit) continue;
    const lead = source.match(/^\s*/)[0],
      trail = source.match(/\s*$/)[0];
    node.nodeValue = pick === 0 ? source : lead + hit[pick - 1] + trail;
  }
  for (const el of root.querySelectorAll('[placeholder],[title],[aria-label],[alt]')) {
    if (!sources.has(el)) sources.set(el, {});
    const saved = sources.get(el);
    for (const attr of ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      if (!(attr in saved)) saved[attr] = el.getAttribute(attr);
      const source = saved[attr];
      const hit = lookup(source);
      if (!hit) continue;
      el.setAttribute(attr, pick === 0 ? source : hit[pick - 1]);
    }
  }
  const title = lookup(document.title);
  if (title) document.title = pick === 0 ? document.title : title[pick - 1];
}
