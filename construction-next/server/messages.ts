// Server-side messages are authored in Dari (they are also the wording of the printed documents).
// The browser sends the interface language with every request, and the error handler replays the
// same sentence in that language — one catalogue, no duplicated validation logic.

import { EN_VOCAB, PS_VOCAB } from '../src/i18n/vocab';

export type ServerLang = 'fa' | 'ps' | 'en';

const psMessages: Record<string, string> = {
  'بنر تعیین نشده است.': 'بنر نه دی ټاکل شوی.',
  'واحد پولی معادل باید با واحد پولی خود بل متفاوت باشد.':
    'د معادل پیسې واحد دې د بل له پیسې واحد څخه بېل وي.',
  'ماه کارکرد را برای این مصرف انتخاب کنید.': 'د دې مصرف لپاره د کار میاشت وټاکئ.',
  'عکس حاضری یا لاگ‌بوک را ضمیمه کنید.': 'د حاضرۍ یا لاګ‌بوک عکس ضمیمه کړئ.',
  'برای «X» باید عکس حاضری یا لاگ‌بوک (سند کارکرد) ضمیمه یا انتخاب شود.':
    'د «X» لپاره دې د حاضرۍ یا لاګ‌بوک (د کارکرد سند) عکس ضمیمه یا وټاکل شي.',
  'دخل پرداخت‌کننده معتبر نیست.': 'د تادیه کوونکي عاید معتبر نه دی.',
  'حساب گیرنده در این پروژه معتبر نیست.': 'د ترلاسه کوونکي حساب په دې پروژه کې معتبر نه دی.',
  'حساب مشتری در این پروژه معتبر نیست.': 'د مشتري حساب په دې پروژه کې معتبر نه دی.',
  'حساب تمویل‌کننده را انتخاب کنید.': 'د تمویل کوونکي حساب وټاکئ.',
  'تصفیه‌حساب از مسیر خودش ثبت می‌شود.': 'تصفیه‌حساب د خپلې لارې له مخې ثبتېږي.',
  'تصفیه‌حساب از مسیر خودش بایگانی می‌شود.': 'تصفیه‌حساب د خپلې لارې له مخې آرشیفېږي.',
  'این کارمند در این پروژه نیست.': 'دا کارکوونکی په دې پروژه کې نشته.',
  'این ماشینری در این پروژه نیست.': 'دا ماشینري په دې پروژه کې نشته.',
  'این قرارداد در این پروژه نیست.': 'دا قرارداد په دې پروژه کې نشته.',
  'ماه ردیف تصفیه در بازهٔ قرارداد نیست.': 'د تصفیې د قطار میاشت د قرارداد په موده کې نه ده.',
  'ترتیب درخواستی معتبر نیست.': 'غوښتل شوی ترتیب معتبر نه دی.',
  'روزها و ساعت‌های کارکرد نمی‌تواند منفی باشد.': 'کاري ورځې او ساعتونه منفي نه شي کېدای.',
  'تصفیه‌حساب یافت نشد.': 'تصفیه‌حساب ونه موندل شو.',
  'رسید تصفیه‌حساب دیگر در دسترس نیست؛ برگه را دوباره ثبت کنید.':
    'د تصفیې رسید نور نه شته؛ پاڼه بیا ولیکئ.',
  'باقی‌داری روغنیات نمی‌تواند منفی باشد.': 'د غوړیو پاتې‌والی منفي نه شي کېدای.',
  'نوعیت طرف معتبر نیست.': 'د طرف ډول معتبر نه دی.',
  'تاریخ ختم (تصفیه) را وارد کنید.': 'د پای نېټه (تصفیه) ولیکئ.',
  'تاریخ شروع قرارداد را وارد کنید.': 'د قرارداد د پیل نېټه ولیکئ.',
  'گیرنده را وارد کنید.': 'ترلاسه کوونکی ولیکئ.',
  'واحد پولی معتبر نیست.': 'پیسې واحد معتبر نه دی.',
  'منبع رسید معتبر نیست.': 'د رسید سرچینه معتبره نه ده.',
  'نوعیت عواید معتبر نیست.': 'د عوایدو ډول معتبر نه دی.',
  'سند حاضری انتخاب‌شده معتبر نیست.': 'ټاکل شوی د حاضرۍ سند معتبر نه دی.',
  'نام طرف را وارد کنید.': 'د اړخ نوم ولیکئ.',
  'مبلغ اجرا / تادیه باید بزرگ‌تر از صفر باشد.': 'د اجرا / تادیه مبلغ دې له صفر څخه زیاته وي.',
  'حساب‌ها از خود سند ساخته می‌شوند؛ حساب دستی ثبت نمی‌شود.':
    'حسابونه د هغه سند له مخې جوړېږي چې اړخ نوموي؛ په کتاب کې لاسي کرښه نه ثبتېږي.',
  'اجازهٔ بایگانی این رکورد را ندارید.': 'دې ریکارډ د ارشیف کولو اجازه نلرئ.',
  'این بخش وجود ندارد.': 'دا برخه نشته.',
  'این راپور وجود ندارد.': 'دا راپور نشته.',
  'این عملیات فقط برای سوپر ادمین مجاز است.': 'دا عملیات یوازې سوپر اډمین کولی شي.',
  'صفحه‌های پرسونل برای ناظر باز نیست؛ خلاصهٔ آن در راپورها و روزنامچه دیده می‌شود.':
    'د پرسونل پاڼې د څارونکي لپاره نه پرانیستل کیږي؛ لنډیز یې په راپورونو او ورځپاڼه کې دی.',
  'این عملیات فقط برای مدیر پروژه و سوپر ادمین مجاز است.':
    'دا عملیات یوازې د پروژې مدیر او سوپر اډمین کولی شي.',
  'بازهٔ تاریخ درست نیست.': 'د نېټو موده سمه نه ده.',
  'برنامهٔ ویندوز را دوباره از میانبر باز کنید.': 'د وینډوز برنامه بیا له شارټ‌کټ څخه پرانیزئ.',
  'تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.': 'د پای نېټه نه شي کولی د پیل نېټې مخکې وي.',
  'ثبت مستقیم در این بخش مجاز نیست.': 'په دې برخه کې مستقیم ثبت اجازه نه لري.',
  'جمع برای این بخش تعریف نشده است.': 'د دې برخې لپاره ټول تعریف شوی نه دی.',
  'حاضری تغییر کرده است. صفحه را تازه کنید و دوباره ثبت کنید.':
    'حاضري بدله شوه. پاڼه تازه کړئ او بیا ثبت کړئ.',
  'برای انتخاب حساب، یک پروژه را انتخاب کنید.': 'د حساب د ټاکلو لپاره یوه پروژه وټاکه.',
  'کد حساب طرف قرارداد ساخته نشد.': 'د قرارداد د اړخ د حساب کوډ جوړ نه شو.',
  'حساب آزمایشی فعال نیست.': 'ازموینه‌ای حساب فعال نه دی.',
  'حساب یافت نشد.': 'حساب ونه موندل شو.',
  'حساب خودتان را نمی‌توانید بایگانی کنید.': 'خپل حساب نه شئ ارشیف کولی.',
  'حساب نخست قبلاً ایجاد شده است.': 'لومړنی حساب مخکې جوړ شوی دی.',
  'درخواست با این شناسه قبلاً ثبت شده است. نخست فهرست اسناد را بازبینی کنید.':
    'دې پېژند سره غوښتنه مخکې ثبت شوې. لومړی د اسنادو لیست وګورئ.',
  'درخواست تأیید نشد. صفحه را دوباره باز کنید.': 'غوښتنه تایید نه شوه. پاڼه بیا پرانیزئ.',
  'دسترسی شما فقط برای مشاهده است.': 'ستاسو لاسرسی یوازې د کتلو دی.',
  'دسترسی مدیریت شما تغییر کرده است.': 'ستاسو د مدیریت لاسرسی بدل شوی دی.',
  'دورهٔ آزمایشی فقط در نصب محلی در دسترس است.': 'ازموینه‌ای موده یوازې په محلي نصب کې ده.',
  // The guard builds this sentence from the shared limits, so the key carries the digits it
  // actually produces (Latin), not the Persian digits a reader would like to see: a key that
  // does not match the sentence is simply not found, and the Pashto reader gets Dari instead.
  'رمز عبور باید بین 8 تا 160 کاراکتر باشد.': 'پاسورډ باید له ۸ تر ۱۶۰ توري وي.',
  'رمز فعلی نادرست است.': 'اوسنی پاسورډ سم نه دی.',
  'روزهای قابل پرداخت نباید از تعداد روزهای ماه بیشتر باشد.':
    'د تادیې وړ ورځې دې د میاشتې له ورځو ډېرې نه وي.',
  'رکورد تغییر کرده است؛ آن را دوباره باز کنید.': 'ریکارډ بدل شوی؛ بیا یې پرانیزئ.',
  'رکورد تغییر کرده است؛ فهرست را تازه کنید.': 'ریکارډ بدل شوی؛ لیست تازه کړئ.',
  'رکورد یافت نشد.': 'ریکارډ ونه موندل شو.',
  'شرکت قابل بایگانی نیست.': 'شرکت نه شي ارشیف کېدلی.',
  'شناسهٔ ثبت معتبر نیست.': 'د ثبت پېژند معتبر نه دی.',
  'ضمیمه یافت نشد.': 'ضمیمه ونه موندل شوه.',
  'فایل نامعتبر است یا حجم آن بیش‌ازحد مجاز است.': 'فایل ناسم دی یا اندازه یې له حده ډېره ده.',
  'فقط کلاینت محلی می‌تواند به این نصب وصل شود.': 'یوازې محلي کلاینت دې نصب ته وصل کېدلی شي.',
  'فهرست در دسترس نیست.': 'لیست شتون نه لري.',
  'فهرست ماشین‌ها معتبر نیست.': 'د ماشینونو لیست معتبر نه دی.',
  'فهرست ماشینری معتبر نیست.': 'د ماشینري لیست معتبر نه دی.',
  'قالب اطلاعات معتبر نیست.': 'د معلوماتو بڼه معتبره نه ده.',
  'قرارداد برای تسویه معتبر نیست.': 'قرارداد د تصفیې لپاره معتبر نه دی.',
  'قرارداد دارای تسویه است و نوع طرف آن قابل تغییر نیست.':
    'قرارداد تصفیه لري او د لوري ډول یې نه شي بدلېدلی.',
  'قرارداد یافت نشد.': 'قرارداد ونه موندل شو.',
  'لطفاً دوباره وارد شوید.': 'مهرباني وکړئ بیا ننوځئ.',
  'لیست پروژه‌ها نامعتبر است.': 'د پروژو لیست ناسم دی.',
  'ماشین به این پروژه تعلق ندارد.': 'ماشین دې پروژې ته اړ نه دی.',
  'ماشینری به این پروژه تعلق ندارد.': 'ماشینري دې پروژې ته اړ نه دی.',
  'ماشین تکراری است.': 'ماشین تکراری دی.',
  'ماشینری تکراری است.': 'ماشینري تکراری دی.',
  'ماشین یافت نشد.': 'ماشین ونه موندل شو.',
  'ماشینری یافت نشد.': 'ماشینري ونه موندل شو.',
  'ماه معتبر انتخاب کنید.': 'معتبره میاشت وټاکه.',
  'مبلغ خارج از محدودهٔ قابل ثبت است.': 'مبلغ د ثبت وړ له حد څخه بهر ده.',
  'مجوز فعال نیست؛ از کارفرما فایل مجوز معتبر بگیرید.':
    'جواز فعال نه دی؛ له کارفرما معتبر جواز فایل واخلئ.',
  'محتوا یا حجم فایل معتبر نیست.': 'د فایل منځپانګه یا اندازه معتبره نه ده.',
  'مشتری را انتخاب کنید.': 'پیریدونکی وټاکه.',
  'مصرف تغییر کرده است؛ دوباره آن را باز کنید.': 'لګښت بدل شوی؛ بیا یې پرانیزئ.',
  'نام حساب دمو قابل تغییر نیست.': 'د ډیمو حساب نوم نه شي بدلېدلی.',
  'نام را وارد کنید.': 'نوم ولیکه.',
  'نام مدیر را وارد کنید.': 'د مدیر نوم ولیکه.',
  'نام کاربری باید حداقل ۳ حرف لاتین یا عدد باشد.': 'کارن نوم باید لږ تر لږه ۳ لاتیني توري یا عدد وي.',
  'نام کاربری یا رمز عبور درست نیست.': 'کارن نوم یا پاسورډ سم نه دی.',
  'نام، نقش و وضعیت کاربر معتبر نیست.': 'د کارن نوم، رول او حالت معتبر نه دی.',
  'نشانگر صفحه معتبر نیست.': 'د پاڼې نښه معتبره نه ده.',
  'تاریخ ختم کرایه نمی‌تواند پیش از آغازش باشد.':
    'د کرایې د پای نېټه نه شي کولای چې د پیل له نېټې مخکې وي.',
  'نشست کلاینت معتبر نیست. برنامه را دوباره باز کنید.': 'د کلاینت ناسته معتبره نه ده. برنامه بیا پرانیزئ.',
  'نمی‌توانید دسترسی یا وضعیت حساب خود را محدود کنید.': 'خپل لاسرسی یا د حساب حالت نه شئ محدود کولی.',
  'نوع فایل مجاز نیست.': 'د فایل ډول اجازه نه لري.',
  'همهٔ کارمندان باید فعال و متعلق به همین پروژه باشند.': 'ټول کارکوونکي باید فعال او همدې پروژې وي.',
  'همهٔ کارمندان باید متعلق به همین پروژه باشند.': 'ټول کارکوونکي باید همدې پروژې ته اړ وي.',
  'این برگه خروجی «همهٔ پروژه‌ها» است و ستون پروژه دارد؛ برای وارد کردن، خروجی یک پروژه را بگیرید یا ستون «پروژه» را بردارید.':
    'دا پاڼه د «ټولو پروژو» پایله ده او د پروژې ستنه لري؛ د واردولو لپاره د یوې پروژې پایله واخلئ یا د «پروژې» ستنه لرې کړئ.',
  'این حساب گردش مالی دارد و بایگانی نمی‌شود؛ نخست اسنادِ آن را بایگانی کنید یا حساب را غیرفعال کنید.':
    'دا حساب مالي ګردش لري او ارشیف نه کیږي؛ لومړی یې اسناد ارشیف کړئ یا حساب غیر فعال کړئ.',
  'حساب این سند بایگانی شده است؛ نخست حساب را از سابقه بازگردانید، سپس سند را.':
    'د دې سند حساب ارشیف شوی دی؛ لومړی حساب له سابقې راوګرځوئ، بیا سند.',
  'همهٔ ماشین‌ها باید متعلق به همین پروژه باشند.': 'ټول ماشینونه باید همدې پروژې ته اړ وي.',
  'برای کارمند غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.':
    'غیر فعال کارکوونکي ته حاضري نه شي لیکل کیدای؛ یوازې د ورځو پاکول ممکن دي.',
  'برای ماشین غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.':
    'غیر فعال ماشین ته حاضري نه شي لیکل کیدای؛ یوازې د ورځو پاکول ممکن دي.',
  'واحد پولی معادل را انتخاب کنید.': 'د معادل اسعار واحد وټاکه.',
  'وضعیت حاضری معتبر نیست.': 'د حاضرۍ حالت معتبر نه دی.',
  'کد حساب آزاد پیدا نشد.': 'د حساب خالي کوډ ونه موندل شو.',
  'کد حساب ساخته نشد.': 'د حساب کوډ جوړ نه شو.',
  'برای خواندن حساب‌ها یک پروژه را انتخاب کنید.': 'د حسابونو لوستلو لپاره یوه پروژه وټاکئ.',
  'روزهای کارکرد نباید از روزهای ماه بیشتر باشد.': 'د کار کړنو ورځې دې د میاشتې له ورځو ډېرې نه وي.',
  'قابل پرداخت نمی‌تواند منفی باشد.': 'د تادیې وړ مبلغ منفي نه شي کېدای.',
  'پروژه در دسترس شما نیست.': 'پروژه ستاسو لاسرسي کې نه ده.',
  'پروژه معتبر نیست.': 'پروژه معتبره نه ده.',
  'برای ثبت حاضری، یک پروژه را انتخاب کنید.': 'د حاضرۍ ثبتولو لپاره یوه پروژه وټاکئ.',
  'کاربر تغییر کرده است.': 'کارن بدل شوی دی.',
  'کاربر یافت نشد.': 'کارن ونه موندل شو.',
  'کارمند تکراری است.': 'کارکوونکی تکراری دی.',
  'کهاته یا نام طرف قرارداد را وارد کنید.': 'کهاته یا د قرارداد لوري نوم ولیکه.',
  'کهاته یافت نشد.': 'کهاته ونه موندل شوه.',
  'کیلومتر ورود نمی‌تواند از کیلومتر خروج کمتر باشد.': 'د ننوتلو کیلومتر د وتلو له کیلومتر کم نه شي کېدلی.',
  'یک تا ۱۰۰ رکورد حاضری لازم است.': 'له ۱ تر ۱۰۰ حاضرۍ ریکارډونو ته اړتیا ده.',
  'یکی از پروژه‌ها دیگر در دسترس نیست.': 'یوه پروژه نوره شتون نه لري.',
  'این تغییر در سابقه پیدا نشد.': 'دا بدلون په تاریخچه کې ونه موندل شو.',
  'این تغییر ستونی برای بازگردانی ندارد.': 'دا بدلون د بېرته راګرځولو لپاره کالم نه لري.',
  'این تغییر قبلاً بازگردانده شده است.': 'دا بدلون مخکې بېرته راګرځول شوی دی.',
  'این ردیف دیگر وجود ندارد؛ آن را از سابقهٔ حذف‌ها بازگردانید.':
    'دا کرښه نوره نشته؛ له حذف شویو تاریخچې څخه یې بېرته راوګرځوه.',
  'این رکورد پس از آن تغییر کرده است. نخست تغییر تازه‌تر را بازگردانید.':
    'دا ریکارډ له هغه وروسته بدل شوی دی. لومړی نوې بدلون بېرته راوګرځوه.',
  'این نوع رکورد قابل بازگردانی نیست.': 'دا ډول ریکارډ بېرته نه شي راګرځېدلی.',
  'بازیابی فقط در نصب محلی در دسترس است.': 'بېرته راګرځول یوازې په محلي نصب کې شتون لري.',
  'بخش داده‌های نمونه فقط در نصب محلی در دسترس است.': 'د نمونې ډاټا برخه یوازې په محلي نصب کې شتون لري.',
  'برای این بخش ورودی اکسل در دسترس نیست.': 'د دې برخې لپاره د ایکسل ننوتل شتون نه لري.',
  'برای این بخش ورودی اکسل در دسترس نیست؛ رکوردها را دستی ثبت کنید.':
    'د دې برخې لپاره د ایکسل ننوتل شتون نه لري؛ ریکارډونه لاسي ثبت کړئ.',
  'تأیید بازیابی ارسال نشد.': 'د بېرته راګرځولو تایید ونه لېږل شو.',
  'تأیید عملیات ارسال نشد.': 'د عملیاتو تایید ونه لېږل شو.',
  'تاریخ حاضری باید در همان ماه انتخاب‌شده باشد.': 'د حاضري نېټه دې په همدې ټاکل شوې میاشت کې وي.',
  'تعداد خانه‌های حاضری باید بین ۱ و ۶۰۰۰ باشد.': 'د حاضري خانې دې له ۱ تر ۶۰۰۰ وي.',
  'تنظیمات معتبر نیست.': 'امستنې معتبرې نه دي.',
  'حجم فایل اکسل باید کمتر از ۲۰ مگابایت باشد.': 'د ایکسل فایل دې له ۲۰ مېګابایټ کم وي.',
  'در هر بار حداکثر ۱۰۰۰ ردیف وارد کنید.': 'په یوه وخت کې تر ۱۰۰۰ کرښو ډېرې مه ننوځوئ.',
  'دفتر نمونهٔ بزرگ در این نصب برابر نشده است.': 'لوی نمونه دفتر په دې نصب کې نه دی پورته شوی.',
  'دو واحد پولی معامله باید متفاوت باشند.': 'د معاملې دوه پیسې واحدونه دې بېل وي.',
  'ردیف حذف‌شده دیگر در جدول نیست؛ از نسخهٔ پشتیبان بازیابی کنید.':
    'حذف شوې کرښه نوره په جدول کې نشته؛ له بیک‌اپ څخه یې بېرته راوګرځوه.',
  'رمز عبور شما درست نیست.': 'ستاسو پاسورډ سم نه دی.',
  'حساب تمویل‌کننده معتبر نیست.': 'د تمویل کوونکي حساب معتبر نه دی.',
  'شناسهٔ سابقه معتبر نیست.': 'د تاریخچې پېژند معتبر نه دی.',
  'عنوان ستون‌ها با قالب این بخش نمی‌خواند؛ نخست خروجی اکسل بگیرید.':
    'د کالمونو سرلیکونه د دې برخې قالب سره نه ځي؛ لومړی ایکسل وباسئ.',
  'فایل اکسل خوانده نشد؛ خروجی اکسل همین بخش را به‌عنوان قالب استفاده کنید.':
    'د ایکسل فایل ونه لوستل شو؛ د همدې برخې ایکسل د قالب په توګه وکاروئ.',
  'فایل اکسل هیچ برگه‌ای ندارد.': 'د ایکسل فایل هیڅ پاڼه نه لري.',
  'ماه را انتخاب کنید.': 'میاشت وټاکه.',
  'مقادیر قبلی این تغییر ثبت نشده است.': 'د دې بدلون پخواني ارزښتونه نه دي ثبت شوي.',
  'نسخهٔ حذف‌شدهٔ این رکورد در دسترس نیست.': 'د دې ریکارډ حذف شوې نسخه نشته.',
  'نوع ردیف حاضری معتبر نیست.': 'د حاضري د کرښې ډول معتبر نه دی.',
  'نوع نمایش حاضری معتبر نیست.': 'د حاضري د ښودلو ډول معتبر نه دی.',
  'همهٔ ماشین‌ها باید فعال و متعلق به همین پروژه باشند.': 'ټول ماشینونه دې فعال او د همدې پروژې وي.',
  'واحد پولی معادل باید با واحد پولی خود رسید متفاوت باشد.':
    'د معادل پیسې واحد دې د رسید له پیسې واحد څخه بېل وي.',
  'پشتیبان‌گیری فقط در نصب محلی در دسترس است.': 'بیک‌اپ یوازې په محلي نصب کې شتون لري.',
  // A purchase bill's own papers: the `expense_scans` table and its upload rules (server/scans.ts).
  'برای دیدن سند مصرف، یک پروژه انتخاب کنید.': 'د مصرف سند د لیدو لپاره یوه پروژه وټاکه.',
  'یک سند مصرف دو بار فرستاده شده است.': 'یو د مصرف سند دوه ځله لېږل شوی دی.',
  'نوع سند مصرف باید عکس (PNG، JPG) یا PDF باشد.': 'د مصرف سند ډول دې عکس (PNG، JPG) یا PDF وي.',
  'نوع سند مصرف باید عکس یا PDF باشد.': 'د مصرف سند ډول دې عکس یا PDF وي.',
  'سند مصرف یافت نشد.': 'د مصرف سند ونه موندل شو.',
  'یک خانه دو بار فرستاده شده است.': 'یوه خانه دوه ځله لېږل شوې ده.',
  'ماشینری معتبر نیست.': 'ماشینري معتبر نه دی.',
  // A settlement sheet's signed scans (server/settlement-scans.ts) and the daily rate (server/rates.ts).
  'فهرست اسناد تصفیه‌حساب معتبر نیست.': 'د تصفیې د اسنادو لیست معتبر نه دی.',
  'سند تصفیه‌حساب معتبر نیست.': 'د تصفیې سند معتبر نه دی.',
  'سند تصفیه‌حساب انتخاب‌شده معتبر نیست.': 'ټاکل شوی د تصفیې سند معتبر نه دی.',
  'یک سند تصفیه‌حساب دو بار فرستاده شده است.': 'یو د تصفیې سند دوه ځله لېږل شوی دی.',
  'نوع سند تصفیه‌حساب باید عکس (PNG، JPG) یا PDF باشد.': 'د تصفیې سند ډول دې عکس (PNG، JPG) یا PDF وي.',
  'نوع سند تصفیه‌حساب باید عکس یا PDF باشد.': 'د تصفیې سند ډول دې عکس یا PDF وي.',
  'سند تصفیه‌حساب یافت نشد.': 'د تصفیې سند ونه موندل شو.',
  'برای دیدن سند تصفیه‌حساب، یک پروژه انتخاب کنید.': 'د تصفیې سند د لیدو لپاره یوه پروژه وټاکه.',
  'نرخ فردا را نمی‌توان ثبت کرد؛ تاریخ نرخ تا امروز است.':
    'د سبا نرخ نه شي ثبتېدای؛ د نرخ نېټه تر نن ورځې پورې ده.',
  'نرخ هر تمویل‌کننده را فقط ناظر همان تمویل‌کننده ثبت می‌کند.':
    'د هر تمویل کوونکي نرخ یوازې د هماغه تمویل کوونکي څارونکی ثبتوي.',
  'نرخ تبدیل معتبر نیست؛ عددی بین ۱ و ۱٬۰۰۰٬۰۰۰ با حداکثر چهار رقم اعشار.':
    'د تبادلې نرخ معتبر نه دی؛ د ۱ او ۱٬۰۰۰٬۰۰۰ ترمنځ عدد په څلورو اعشاریو ډیجیټونو پورې.',
  'این نرخ در همین حال عوض شده است؛ صفحه را تازه کنید.': 'دا نرخ هم مهال بدل شوی؛ پاڼه تازه کړئ.',
  'نرخ یافت نشد.': 'نرخ ونه موندل شو.',
};

const enMessages: Record<string, string> = {
  'واحد پولی معادل باید با واحد پولی خود بل متفاوت باشد.':
    "The equivalent currency must differ from the bill's own currency.",
  'ماه کارکرد را برای این مصرف انتخاب کنید.': 'Choose the worked month for this bill.',
  'عکس حاضری یا لاگ‌بوک را ضمیمه کنید.': 'Attach the attendance sheet or the logbook scan.',
  'برای «X» باید عکس حاضری یا لاگ‌بوک (سند کارکرد) ضمیمه یا انتخاب شود.':
    'For «X» an attendance sheet or logbook (a work sheet) must be attached or chosen.',
  'دخل پرداخت‌کننده معتبر نیست.': 'That paying income is not valid.',
  'حساب گیرنده در این پروژه معتبر نیست.': "The receiver's account is not valid in this project.",
  'حساب مشتری در این پروژه معتبر نیست.': "The customer's account is not valid in this project.",
  'حساب تمویل‌کننده را انتخاب کنید.': 'Choose the funder account.',
  'تصفیه‌حساب از مسیر خودش ثبت می‌شود.': 'A settlement is saved through its own section.',
  'تصفیه‌حساب از مسیر خودش بایگانی می‌شود.': 'A settlement is archived through its own section.',
  'این کارمند در این پروژه نیست.': 'That employee is not in this project.',
  'این ماشینری در این پروژه نیست.': 'That machine is not in this project.',
  'این قرارداد در این پروژه نیست.': 'That contract is not in this project.',
  'ماه ردیف تصفیه در بازهٔ قرارداد نیست.': 'A settlement row month falls outside the contract term.',
  'ترتیب درخواستی معتبر نیست.': 'The requested order is not valid.',
  'روزها و ساعت‌های کارکرد نمی‌تواند منفی باشد.': 'Worked days and hours cannot be negative.',
  'تصفیه‌حساب یافت نشد.': 'Settlement not found.',
  'رسید تصفیه‌حساب دیگر در دسترس نیست؛ برگه را دوباره ثبت کنید.':
    'The settlement receipt is no longer available; save the sheet again.',
  'باقی‌داری روغنیات نمی‌تواند منفی باشد.': 'The oil remainder cannot be negative.',
  'نوعیت طرف معتبر نیست.': 'That party type is not valid.',
  'تاریخ ختم (تصفیه) را وارد کنید.': 'Enter the settlement end date.',
  'تاریخ شروع قرارداد را وارد کنید.': 'Enter the contract start date.',
  'گیرنده را وارد کنید.': 'Enter the receiver.',
  'واحد پولی معتبر نیست.': 'That currency is not valid.',
  'منبع رسید معتبر نیست.': 'That receipt source is not valid.',
  'نوعیت عواید معتبر نیست.': 'That revenue kind is not valid.',
  'سند حاضری انتخاب‌شده معتبر نیست.': 'The chosen attendance sheet is not valid.',
  'نام طرف را وارد کنید.': 'Enter the party name.',
  'مبلغ اجرا / تادیه باید بزرگ‌تر از صفر باشد.': 'The work / payment amount must be more than zero.',
  'حساب‌ها از خود سند ساخته می‌شوند؛ حساب دستی ثبت نمی‌شود.':
    'Accounts are made by the document that names the party; the book takes no typed row.',
  'اجازهٔ بایگانی این رکورد را ندارید.': 'You may not archive this record.',
  'این بخش وجود ندارد.': 'This section does not exist.',
  'این راپور وجود ندارد.': 'That report does not exist.',
  'این عملیات فقط برای سوپر ادمین مجاز است.': 'Only a super admin may do this.',
  'صفحه‌های پرسونل برای ناظر باز نیست؛ خلاصهٔ آن در راپورها و روزنامچه دیده می‌شود.':
    'A viewer does not open the personnel pages; their summary sits in the reports and the day book.',
  'این عملیات فقط برای مدیر پروژه و سوپر ادمین مجاز است.':
    'Only the project manager or a super admin may do this.',
  'بازهٔ تاریخ درست نیست.': 'The date range is not valid.',
  'برنامهٔ ویندوز را دوباره از میانبر باز کنید.': 'Open the Windows app again from its shortcut.',
  'تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.': 'The end date cannot be before the start date.',
  'ثبت مستقیم در این بخش مجاز نیست.': 'Direct entry is not allowed in this section.',
  'جمع برای این بخش تعریف نشده است.': 'No total is defined for this section.',
  'حاضری تغییر کرده است. صفحه را تازه کنید و دوباره ثبت کنید.':
    'Attendance changed. Refresh the page and record it again.',
  'برای انتخاب حساب، یک پروژه را انتخاب کنید.': 'Choose a project to pick an account.',
  'کد حساب طرف قرارداد ساخته نشد.': 'The account code for the contract party was not created.',
  'حساب آزمایشی فعال نیست.': 'The demo account is not active.',
  'حساب یافت نشد.': 'The account was not found.',
  'حساب خودتان را نمی‌توانید بایگانی کنید.': 'You cannot archive your own account.',
  'حساب نخست قبلاً ایجاد شده است.': 'The first account has already been created.',
  'درخواست با این شناسه قبلاً ثبت شده است. نخست فهرست اسناد را بازبینی کنید.':
    'A request with this ID was already recorded. Review the documents list first.',
  'درخواست تأیید نشد. صفحه را دوباره باز کنید.': 'The request was not verified. Reload the page.',
  'دسترسی شما فقط برای مشاهده است.': 'You have read-only access.',
  'دسترسی مدیریت شما تغییر کرده است.': 'Your administrator access has changed.',
  'دورهٔ آزمایشی فقط در نصب محلی در دسترس است.': 'The trial is only available in a local installation.',
  'رمز عبور باید بین 8 تا 160 کاراکتر باشد.': 'The password must be 8 to 160 characters.',
  'رمز فعلی نادرست است.': 'The current password is wrong.',
  'روزهای قابل پرداخت نباید از تعداد روزهای ماه بیشتر باشد.':
    'Payable days cannot exceed the number of days in the month.',
  'رکورد تغییر کرده است؛ آن را دوباره باز کنید.': 'The record changed; open it again.',
  'رکورد تغییر کرده است؛ فهرست را تازه کنید.': 'The record changed; refresh the list.',
  'رکورد یافت نشد.': 'Record not found.',
  'شرکت قابل بایگانی نیست.': 'The company cannot be archived.',
  'شناسهٔ ثبت معتبر نیست.': 'The record ID is not valid.',
  'ضمیمه یافت نشد.': 'Attachment not found.',
  'فایل نامعتبر است یا حجم آن بیش‌ازحد مجاز است.': 'The file is invalid or too large.',
  'فقط کلاینت محلی می‌تواند به این نصب وصل شود.': 'Only the local client can reach this installation.',
  'فهرست در دسترس نیست.': 'The list is not available.',
  'فهرست ماشین‌ها معتبر نیست.': 'The machinery list is not valid.',
  'فهرست ماشینری معتبر نیست.': 'The machinery list is not valid.',
  'قالب اطلاعات معتبر نیست.': 'The submitted data is not valid.',
  'قرارداد برای تسویه معتبر نیست.': 'That contract cannot be settled.',
  'قرارداد یافت نشد.': 'Contract not found.',
  'لطفاً دوباره وارد شوید.': 'Please sign in again.',
  'لیست پروژه‌ها نامعتبر است.': 'The project list is not valid.',
  'ماشین به این پروژه تعلق ندارد.': 'That machine does not belong to this project.',
  'ماشینری به این پروژه تعلق ندارد.': 'That machine does not belong to this project.',
  'ماشین تکراری است.': 'That machine is already registered.',
  'ماشینری تکراری است.': 'That machine is already registered.',
  'ماشین یافت نشد.': 'Machine not found.',
  'ماشینری یافت نشد.': 'Machine not found.',
  'ماه معتبر انتخاب کنید.': 'Choose a valid month.',
  'مبلغ خارج از محدودهٔ قابل ثبت است.': 'The amount is outside the recordable range.',
  'مجوز فعال نیست؛ از کارفرما فایل مجوز معتبر بگیرید.':
    'The licence is not active; get a valid licence file from the operator.',
  'محتوا یا حجم فایل معتبر نیست.': 'The file content or size is not valid.',
  'مشتری را انتخاب کنید.': 'Choose a customer.',
  'مصرف تغییر کرده است؛ دوباره آن را باز کنید.': 'The expense changed; open it again.',
  'نام حساب دمو قابل تغییر نیست.': 'The demo account name cannot be changed.',
  'نام را وارد کنید.': 'Enter the name.',
  'نام مدیر را وارد کنید.': 'Enter the manager name.',
  'نام کاربری باید حداقل ۳ حرف لاتین یا عدد باشد.':
    'The username needs at least 3 Latin letters or digits.',
  'نام کاربری یا رمز عبور درست نیست.': 'The username or password is wrong.',
  'نام، نقش و وضعیت کاربر معتبر نیست.': 'The user name, role or status is not valid.',
  'نشانگر صفحه معتبر نیست.': 'The page cursor is not valid.',
  'تاریخ ختم کرایه نمی‌تواند پیش از آغازش باشد.': 'The end of the hire cannot be before its start.',
  'نشست کلاینت معتبر نیست. برنامه را دوباره باز کنید.':
    'The client session is not valid. Open the app again.',
  'نمی‌توانید دسترسی یا وضعیت حساب خود را محدود کنید.':
    'You cannot restrict your own access or account status.',
  'نوع فایل مجاز نیست.': 'That file type is not allowed.',
  'همهٔ کارمندان باید فعال و متعلق به همین پروژه باشند.':
    'Every employee must be active and belong to this project.',
  'همهٔ کارمندان باید متعلق به همین پروژه باشند.': 'Every employee must belong to this project.',
  'این برگه خروجی «همهٔ پروژه‌ها» است و ستون پروژه دارد؛ برای وارد کردن، خروجی یک پروژه را بگیرید یا ستون «پروژه» را بردارید.':
    'This sheet is the “all projects” export and has a project column; import a single project’s export, or remove that column.',
  'این حساب گردش مالی دارد و بایگانی نمی‌شود؛ نخست اسنادِ آن را بایگانی کنید یا حساب را غیرفعال کنید.':
    'This account still has movements and cannot be archived; archive its documents first, or mark it inactive.',
  'حساب این سند بایگانی شده است؛ نخست حساب را از سابقه بازگردانید، سپس سند را.':
    'This document’s account is archived; restore the account from the history first, then the document.',
  'همهٔ ماشین‌ها باید متعلق به همین پروژه باشند.': 'Every machine must belong to this project.',
  'برای کارمند غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.':
    'Attendance cannot be written for an inactive employee; only clearing a day is allowed.',
  'برای ماشین غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.':
    'Attendance cannot be written for an inactive machine; only clearing a day is allowed.',
  'واحد پولی معادل را انتخاب کنید.': 'Choose the equivalent currency.',
  'وضعیت حاضری معتبر نیست.': 'The attendance status is not valid.',
  'کد حساب آزاد پیدا نشد.': 'No free account code was found.',
  'کد حساب ساخته نشد.': 'The account code could not be made.',
  'برای خواندن حساب‌ها یک پروژه را انتخاب کنید.': 'Choose one project to read its accounts.',
  'روزهای کارکرد نباید از روزهای ماه بیشتر باشد.': 'Days worked cannot be more than the days of the month.',
  'قابل پرداخت نمی‌تواند منفی باشد.': 'The net payable cannot be negative.',
  'پروژه در دسترس شما نیست.': 'That project is not available to you.',
  'پروژه معتبر نیست.': 'That is not a valid project.',
  'برای ثبت حاضری، یک پروژه را انتخاب کنید.': 'Choose one project to record attendance.',
  'کاربر تغییر کرده است.': 'The user changed.',
  'کاربر یافت نشد.': 'User not found.',
  'کارمند تکراری است.': 'That employee is already registered.',
  'کهاته یا نام طرف قرارداد را وارد کنید.': 'Enter a kahta or a counterparty name.',
  'کهاته یافت نشد.': 'Kahta not found.',
  'کیلومتر ورود نمی‌تواند از کیلومتر خروج کمتر باشد.':
    'The return kilometres cannot be lower than the departure kilometres.',
  'یک تا ۱۰۰ رکورد حاضری لازم است.': 'One to 100 attendance records are required.',
  'یکی از پروژه‌ها دیگر در دسترس نیست.': 'One of the projects is no longer available.',
  'این تغییر در سابقه پیدا نشد.': 'That change was not found in the history.',
  'این تغییر ستونی برای بازگردانی ندارد.': 'That change has no column to restore.',
  'این تغییر قبلاً بازگردانده شده است.': 'That change was already reverted.',
  'این ردیف دیگر وجود ندارد؛ آن را از سابقهٔ حذف‌ها بازگردانید.':
    'That row no longer exists; restore it from the deleted history.',
  'این رکورد پس از آن تغییر کرده است. نخست تغییر تازه‌تر را بازگردانید.':
    'This record changed after that. Revert the newer change first.',
  'این نوع رکورد قابل بازگردانی نیست.': 'This kind of record cannot be restored.',
  'بنر تعیین نشده است.': 'No banner is set.',
  'بازیابی فقط در نصب محلی در دسترس است.': 'Restoring is only available in a local installation.',
  'بخش داده‌های نمونه فقط در نصب محلی در دسترس است.':
    'Sample data is only available in a local installation.',
  'برای این بخش ورودی اکسل در دسترس نیست.': 'Excel import is not available for this section.',
  'برای این بخش ورودی اکسل در دسترس نیست؛ رکوردها را دستی ثبت کنید.':
    'Excel import is not available for this section; enter the records by hand.',
  'تأیید بازیابی ارسال نشد.': 'The restore confirmation was not sent.',
  'تأیید عملیات ارسال نشد.': 'The confirmation was not sent.',
  'تاریخ حاضری باید در همان ماه انتخاب‌شده باشد.': 'An attendance date must fall inside the month chosen.',
  'تعداد خانه‌های حاضری باید بین ۱ و ۶۰۰۰ باشد.':
    'The number of attendance cells must be between 1 and 6,000.',
  'تنظیمات معتبر نیست.': 'Those settings are not valid.',
  'حجم فایل اکسل باید کمتر از ۲۰ مگابایت باشد.': 'The Excel file must be smaller than 20 MB.',
  'در هر بار حداکثر ۱۰۰۰ ردیف وارد کنید.': 'Import at most 1,000 rows at a time.',
  'دفتر نمونهٔ بزرگ در این نصب برابر نشده است.':
    'The large sample office is not loaded in this installation.',
  'دو واحد پولی معامله باید متفاوت باشند.': 'The two currencies of an exchange must differ.',
  'ردیف حذف‌شده دیگر در جدول نیست؛ از نسخهٔ پشتیبان بازیابی کنید.':
    'The deleted row is no longer in the table; restore it from a backup.',
  'رمز عبور شما درست نیست.': 'Your password is not correct.',
  'حساب تمویل‌کننده معتبر نیست.': 'That funding account is not valid.',
  'شناسهٔ سابقه معتبر نیست.': 'That history id is not valid.',
  'عنوان ستون‌ها با قالب این بخش نمی‌خواند؛ نخست خروجی اکسل بگیرید.':
    "The column headers do not match this section's template; export Excel first.",
  'فایل اکسل خوانده نشد؛ خروجی اکسل همین بخش را به‌عنوان قالب استفاده کنید.':
    "The Excel file could not be read; use this section's Excel export as the template.",
  'فایل اکسل هیچ برگه‌ای ندارد.': 'The Excel file has no sheet.',
  'ماه را انتخاب کنید.': 'Choose a month.',
  'مقادیر قبلی این تغییر ثبت نشده است.': 'The previous values of that change were not recorded.',
  'نسخهٔ حذف‌شدهٔ این رکورد در دسترس نیست.': 'The deleted copy of this record is not available.',
  'نوع ردیف حاضری معتبر نیست.': 'That kind of attendance row is not valid.',
  'نوع نمایش حاضری معتبر نیست.': 'That attendance view is not valid.',
  'همهٔ ماشین‌ها باید فعال و متعلق به همین پروژه باشند.':
    'Every machine must be active and belong to this project.',
  'واحد پولی معادل باید با واحد پولی خود رسید متفاوت باشد.':
    "The equivalent currency must differ from the receipt's own currency.",
  'پشتیبان‌گیری فقط در نصب محلی در دسترس است.': 'Backups are only available in a local installation.',
  'یک خانه دو بار فرستاده شده است.': 'One cell was sent twice.',
  // A purchase bill's own papers (server/scans.ts).
  'برای دیدن سند مصرف، یک پروژه انتخاب کنید.': 'Choose a project to view a bill scan.',
  'یک سند مصرف دو بار فرستاده شده است.': 'The same bill scan was sent twice.',
  'نوع سند مصرف باید عکس (PNG، JPG) یا PDF باشد.': 'A bill scan must be an image (PNG, JPG) or a PDF.',
  'نوع سند مصرف باید عکس یا PDF باشد.': 'A bill scan must be an image or a PDF.',
  'سند مصرف یافت نشد.': 'The bill scan was not found.',
  'ماشینری معتبر نیست.': 'That machine is not valid.',
  // A settlement sheet's signed scans (server/settlement-scans.ts) and the daily rate (server/rates.ts).
  'فهرست اسناد تصفیه‌حساب معتبر نیست.': 'The settlement scan list is not valid.',
  'سند تصفیه‌حساب معتبر نیست.': 'That settlement scan is not valid.',
  'سند تصفیه‌حساب انتخاب‌شده معتبر نیست.': 'The chosen settlement scan is not valid.',
  'یک سند تصفیه‌حساب دو بار فرستاده شده است.': 'The same settlement scan was sent twice.',
  'نوع سند تصفیه‌حساب باید عکس (PNG، JPG) یا PDF باشد.':
    'A settlement scan must be an image (PNG, JPG) or a PDF.',
  'نوع سند تصفیه‌حساب باید عکس یا PDF باشد.': 'A settlement scan must be an image or a PDF.',
  'سند تصفیه‌حساب یافت نشد.': 'The settlement scan was not found.',
  'برای دیدن سند تصفیه‌حساب، یک پروژه انتخاب کنید.': 'Choose a project to view a settlement scan.',
  'نرخ فردا را نمی‌توان ثبت کرد؛ تاریخ نرخ تا امروز است.':
    "Tomorrow's rate cannot be recorded; the rate date is up to today.",
  'نرخ هر تمویل‌کننده را فقط ناظر همان تمویل‌کننده ثبت می‌کند.':
    "A funder's rate is recorded only by that funder's supervisor.",
  'نرخ تبدیل معتبر نیست؛ عددی بین ۱ و ۱٬۰۰۰٬۰۰۰ با حداکثر چهار رقم اعشار.':
    'The rate is not valid; a number from 1 to 1,000,000 with up to four decimals.',
  'این نرخ در همین حال عوض شده است؛ صفحه را تازه کنید.': 'This rate just changed; refresh the page.',
  'نرخ یافت نشد.': 'The rate was not found.',
};

/** Extra sentences the error handler and licence gate emit outside `fail(…)`. */
const extra: Record<string, [string, string]> = {
  'عملیات همزمان انجام شد. تازه کنید و دوباره تلاش کنید.': [
    'عملیات هم مهال ترسره شو. تازه کړئ او بیا هڅه وکړئ.',
    'Another change happened at the same time. Refresh and try again.',
  ],
  'راپور طول کشید. بازهٔ کوتاه‌تر یا فیلتر دقیق‌تر انتخاب کنید.': [
    'راپور ډېر وخت ونیو. لنډه موده یا دقیق فلټر وټاکه.',
    'The report took too long. Choose a shorter range or a tighter filter.',
  ],
  'این کد، نمبر یا نام قبلاً ثبت شده است.': [
    'دا کوډ، نمبر یا نوم مخکې ثبت شوی دی.',
    'That code, number or name is already recorded.',
  ],
  'عملیات کامل نشد. دسترسی فایل یا وضعیت دیتابیس را بررسی کنید.': [
    'عملیات بشپړ نه شو. د فایل لاسرسی یا د ډیټابیس حالت وګورئ.',
    'The operation did not finish. Check file permissions or the database state.',
  ],
  'درخواست معتبر نیست.': ['غوښتنه معتبره نه ده.', 'The request is not valid.'],
  'عملیات انجام نشد.': ['عملیات ترسره نه شو.', 'The operation did not complete.'],
  'ارتباط با سرور برقرار نیست. اتصال شبکه را بررسی کنید.': [
    'له سرور سره اړیکه نشته. شبکه وګورئ.',
    'No connection to the server. Check the network.',
  ],
  'دریافت اطلاعات ناموفق بود.': ['معلومات ترلاسه نه شول.', 'Could not load the data.'],
  'در حال ذخیره…': ['خوندي کېږي…', 'Saving…'],
  'ساعات کارکرد از ساعت‌های همین ماه بیشتر است.': [
    'کاري ساعتونه د همدې میاشتې له ساعتونو ډېر دي.',
    'The hours worked exceed the hours of this month.',
  ],
  'فایل ناشناس': ['ناسم فایل', 'Unknown file'],
  'عدد یا تعداد اعشار معتبر نیست.': [
    'عدد یا د اعشارو شمېره سمه نه ده.',
    'The number or its decimal places are not valid.',
  ],
  'مبلغ معاش/کرایه نمی‌تواند منفی باشد.': [
    'د معاش/کرایې مبلغ منفی نه شي کېدای.',
    'The wage/hire cannot be negative.',
  ],
};

/**
 * The wrapper sentences the field checks are built from.
 *
 * `text(v, 180, f.label)` and friends cannot be looked up as one sentence: the label inside them is
 * the catalogue's Dari and the sentence around it is the guard's own, so no table of whole sentences
 * can hold them. They are translated in two pieces instead — the label comes from the interface
 * vocabulary (`src/i18n/vocab.ts`, the same words the form shows above the field), and the frame
 * around it is below. The frame is anchored so it cannot swallow a label that happens to end in a
 * shared word: `د مدیر نوم را وارد کنید.` is a sentence of its own and stays untranslated as a whole.
 */
const framePatterns: [RegExp, [string, string]][] = [
  [
    /^(.+): عدد یا تعداد اعشار معتبر نیست\.$/,
    ['په $1 کې عدد یا د اعشارو شمېره سمه نه ده.', '$1: the number or its decimal places are not valid.'],
  ],
  [
    /^(.+) باید به صورت متن عددی معتبر وارد شود\.$/,
    ['$1 باید د سم عددي متن په توګه ولیکل شي.', '$1 must be entered as a valid numeric value.'],
  ],
  [
    /^(.+) خارج از محدودهٔ مجاز است\.$/,
    ['$1 له اجازه‌ورې حد څخه بهر دی.', '$1 is outside the allowed range.'],
  ],
  [/^(.+) بیش‌ازحد طولانی یا نامعتبر است\.$/, ['$1 ډېر اوږد یا ناسم دی.', '$1 is too long or not valid.']],
  // A name is refused for two different reasons and the office is told which: a name holding markup
  // and a name too long for the header are different mistakes with different cures.
  [
    /^(.+) نمی‌تواند دارای < > " ' ` باشد\.$/,
    ['$1 نه شي کولی < > " \' ` ولري.', '$1 must not contain < > " \' ` .'],
  ],
  [
    /^(.+) نباید بیش از (\d+) کاراکتر باشد\.$/,
    ['$1 باید له $2 تورو ډېر نه وي.', '$1 must be at most $2 characters.'],
  ],
  [
    /^(.+) در این پروژه معتبر نیست\.$/,
    ['$1 په دې پروژه کې معتبر نه دی.', '$1 is not valid in this project.'],
  ],
  [/^(.+) باید بزرگ‌تر از صفر باشد\.$/, ['$1 باید له صفر څخه لوی وي.', '$1 must be greater than zero.']],
  [/^(.+) را وارد کنید\.$/, ['$1 ولیکئ.', 'Enter $1.']],
  [/^(.+) معتبر نیست\.$/, ['$1 معتبر نه دی.', '$1 is not valid.']],
  // The sentence carries a bare number, so it has its own frame rather than the label machinery.
  // The limits are interpolated from the shared constants, so the sentence must be recognised for any
  // numbers, not only the ones it happens to be today.
  [
    /^رمز عبور باید بین (\d+) تا (\d+) کاراکتر باشد\.$/,
    ['پاسورډ باید له $1 تر $2 توري وي.', 'The password must be $1 to $2 characters.'],
  ],
  [
    /^تعداد ردیف نباید بیشتر از (\d+) باشد\.$/,
    ['د ردیفو شمېر دې له $1 څخه ډېر نه وي.', 'The page cannot hold more than $1 rows.'],
  ],
  // The sheet checks name the row they stopped at and then their own reason. The reason may itself be
  // a label from the catalogue or a sentence this file already knows, so it is translated first and
  // the row is put in front of it.
  [
    /^ردیف (\d+): (.+) را وارد کنید\. این ستون در برگه خالی است و پر کردنش با مقدار پیش‌فرض، سند را بی‌آنکه کسی بداند عوض می‌کند\.$/,
    [
      '$1 کرښه: $2 ولیکئ. دا ستون په پاڼه کې تش دی او په خپل سریښ ارزش ډکول سند بې‌خبره بدلوي.',
      'Row $1: enter $2. The column is empty in the sheet, and filling it with a default would change the document without anyone noticing.',
    ],
  ],
  [
    /^ردیف (\d+): (.+) «(.+)» در این پروژه پیدا نشد\.$/,
    ['$1 کرښه: $2 «$3» په دې پروژه کې ونه موندل شو.', 'Row $1: $2 "$3" was not found in this project.'],
  ],
  [
    /^ردیف (\d+): (.+) نمبر سند را خالی بگذارید تا خودکار شمرده شود\.$/,
    [
      '$1 کرښه: $2 د سند نمبر تش پرېږدئ چې پخپله وشمېرل شي.',
      'Row $1: $2 leave the document number empty so it is counted automatically.',
    ],
  ],
  // A bill may carry only so many scans, and only so much weight. The numbers are interpolated from
  // the shared limits, so the frames match any number and read the same in every language.
  [
    /^یک مصرف حداکثر (\d+) سند می‌تواند داشته باشد\.$/,
    ['یو مصرف ډېر څه $1 سندونه کولی شي.', 'One bill may carry at most $1 scans.'],
  ],
  [
    /^مجموع اسناد یک مصرف نباید از (\d+) مگابایت بیشتر باشد\.$/,
    [
      'د یوه مصرف د اسنادو ټول دې له $1 میګابایټو ډېر نه وي.',
      'The scans of one bill may not exceed $1 MB in total.',
    ],
  ],
  // The same two ceilings for a settlement sheet's signed scans.
  [
    /^یک تصفیه‌حساب حداکثر (\d+) سند می‌تواند داشته باشد\.$/,
    ['یو تصفیه‌حساب ډېر څه $1 سندونه کولی شي.', 'One settlement sheet may carry at most $1 scans.'],
  ],
  [
    /^مجموع اسناد یک تصفیه‌حساب نباید از (\d+) مگابایت بیشتر باشد\.$/,
    [
      'د یوه تصفیه‌حساب د اسنادو ټول دې له $1 میګابایټو ډېر نه وي.',
      'The scans of one settlement sheet may not exceed $1 MB in total.',
    ],
  ],
  [
    /^ناظر نرخ را تا (\d+) روز گذشته می‌تواند ثبت یا اصلاح کند\.$/,
    [
      'څارونکی نرخ تر $1 ورځو مخکې پورې ثبت یا سم کولی شي.',
      'A supervisor may record or correct a rate up to $1 days back.',
    ],
  ],
  // The plain «row N: reason» form comes last: it matches anything, so the frames above must be
  // tried first or they would never be reached.
  [/^ردیف (\d+): (.+)$/, ['$1 کرښه: $2', 'Row $1: $2']],
  [
    /^این ستون‌ها در برگه نیستند: (.+)\. عنوان ستون‌ها را از «قالب ورودی» بردارید\.$/,
    [
      'دا ستونونه په پاڼه کې نشته: $1. د ستونونو سرلیکونه له «د ننوتلو بڼه» واخلئ.',
      'These columns are not in the sheet: $1. Take the column headings from the import template.',
    ],
  ],
];

/**
 * A sentence the guard does not know, translated through its frame and its label.
 * Returns null when neither piece recognises it, so `say` can fall back as before.
 */
function fromParts(lang: Exclude<ServerLang, 'fa'>, text: string): string | null {
  // The guard builds these sentences on every save; the answer never changes, so it is kept.
  const key = lang + '\u0000' + text;
  const hit = partCache.get(key);
  if (hit !== undefined) return hit;
  let answer: string | null = null;
  for (const [pattern, [psText, enText]] of framePatterns) {
    const m = pattern.exec(text);
    if (!m) continue;
    const label = (lang === 'ps' ? PS_VOCAB : EN_VOCAB)[m[1]] ?? m[1];
    // A nested reason (a row sentence around a database message) is translated before it is used.
    const inner = (n: number) => {
      if (n === 1) return label;
      const raw = m[n] ?? '';
      // A quoted reference is a name the sheet typed, not a sentence: it is shown as written.
      return n === 3 ? raw : ((lang === 'ps' ? PS_VOCAB : EN_VOCAB)[raw] ?? raw);
    };
    const value = (n: number) => {
      const raw = inner(n);
      if (n === 1) return raw;
      const nested = extra[raw];
      if (nested) return lang === 'ps' ? nested[0] : nested[1];
      return (lang === 'ps' ? psMessages : enMessages)[raw] ?? raw;
    };
    answer = (lang === 'ps' ? psText : enText).replace(/\$(\d)/g, (_, n: string) => value(Number(n)));
    break;
  }
  partCache.set(key, answer);
  return answer;
}
const partCache = new Map<string, string | null>();

export function serverLang(value: unknown): ServerLang {
  return value === 'ps' || value === 'en' ? value : 'fa';
}

/** Translates one Dari server sentence; unknown sentences pass through unchanged. */
export function say(lang: ServerLang, text: string): string {
  if (lang === 'fa') return text;
  const hit = extra[text];
  if (hit) return lang === 'ps' ? hit[0] : hit[1];
  const table = lang === 'ps' ? psMessages : enMessages;
  return table[text] ?? fromParts(lang, text) ?? text;
}
