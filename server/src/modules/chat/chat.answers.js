// Every sentence the chat assistant can say, in Arabic and English (ADR-043). Facts (names, prices, documents,
// addresses, hours) always come from the knowledge built from the database; the fixed sentences below only state
// the office's policies (ADR-007 24-hour rule, ADR-008 automatic refund, ADR-013 no credentials).
// The catalog exists only in Arabic, so English answers contain Arabic names and addresses.

const AR = {
  price: 'السعر',
  noPrice: 'غير محدد حاليًا، يرجى التواصل مع الفرع',
  documents: 'المستندات المطلوبة',
  noDocuments: 'لم تُحدَّد مستندات لهذه الخدمة',
  documentsNote:
    'القائمة إرشادية وقد تختلف حسب حالتك ومتطلبات الجهة الرسمية. لا نطلب رفع أي مستندات عبر الموقع.',
  bookHint: 'للحجز افتح صفحة الخدمة واضغط «احجز الخدمة».',
  branchesTitle: 'فروعنا:',
  hoursLabel: 'الدوام',
  hoursTitle: 'أوقات الدوام:',
  noBranches: 'لا توجد فروع متاحة حاليًا.',
  track:
    'لتتبع طلبك افتح صفحة «تتبع طلبك» من أعلى الموقع وأدخل رمز الطلب ورقم الجوال. لا أستطيع الاطلاع على الطلبات.',
  refund:
    'إذا لم يُنجز طلبك خلال 24 ساعة من تأكيد الدفع يُسترجع المبلغ تلقائيًا إلى وسيلة الدفع، وقد يستغرق ظهوره في حسابك عدة أيام عمل حسب البنك. ويصلك بريد إلكتروني بذلك.',
  duration:
    'يُنجز طلبك خلال 24 ساعة من تأكيد الدفع، وتستلمه من الفرع الذي اخترته. إذا لم يُنجز خلال 24 ساعة يُسترجع المبلغ تلقائيًا.',
  payment:
    'الدفع إلكتروني عند الحجز: اختر الخدمة، عبّئ النموذج، ثم ادفع بالبطاقة في صفحة الدفع. لا تكتب بيانات بطاقتك في هذه المحادثة.',
  booking:
    'للحجز: افتح صفحة الخدمة، اضغط «احجز الخدمة»، عبّئ النموذج واختر الفرع، ثم ادفع إلكترونيًا. ستحصل على رمز طلب لتتبعه. لا أستطيع الحجز نيابة عنك.',
  servicesTitle: 'خدماتنا مقسّمة إلى:',
  servicesHint: 'تصفّح الخدمات من الصفحة الرئيسية، أو اسألني عن خدمة باسمها.',
  contact: 'لا أستطيع تحويلك إلى موظف، ويسعدنا استقبالك في أحد فروعنا:',
  credentials:
    'تنبيه: شركة الرمز لا تطلب أبدًا كلمات المرور أو رموز التحقق (مثل أبشر أو نفاذ) أو بيانات البطاقة، لا هنا ولا بالهاتف. لا تشاركها مع أحد.',
  personalData:
    'تنبيه: لا تكتب أرقامك الشخصية (الجوال أو الهوية أو البطاقة) أو بريدك هنا، فلا حاجة لها للإجابة.',
  greeting:
    'أهلًا بك! أنا مساعد شركة الرمز الرقمية للخدمات العامة والتعقيب. اسألني عن أسعار الخدمات والمستندات المطلوبة، أو الفروع وأوقات الدوام.',
  thanks: 'العفو! هل تريد معرفة شيء آخر؟',
  whichService: 'عن أي خدمة تسأل؟ اكتب اسم الخدمة.',
  candidates: 'هل تقصد إحدى هذه الخدمات؟',
  notUnderstood:
    'عذرًا، لم أفهم سؤالك. أستطيع الإجابة عن أسعار الخدمات ومستنداتها، والفروع وأوقات الدوام، والدفع والاسترجاع وتتبع الطلب. ولأي سؤال آخر يسعدنا استقبالك في أحد فروعنا.',
  suggestions: (example) => [
    example ? `كم سعر ${example}؟` : 'ما هي خدماتكم؟',
    'أين فروعكم؟',
    'متى يُسترجع المبلغ؟',
  ],
  list: '، ',
};

const EN = {
  price: 'Price',
  noPrice: 'not set at the moment, please contact a branch',
  documents: 'Required documents',
  noDocuments: 'no documents are listed for this service',
  documentsNote:
    'The list is a guide and may differ with your case and the authority. We do not collect any documents through the website.',
  bookHint: 'To book, open the service page and press the booking button.',
  branchesTitle: 'Our branches:',
  hoursLabel: 'hours',
  hoursTitle: 'Working hours:',
  noBranches: 'No branch is open at the moment.',
  track:
    'To track your request, open the "Track your request" page at the top of the site and enter your request code and mobile number. I cannot see any request.',
  refund:
    'If your request is not completed within 24 hours of the payment being confirmed, the amount is refunded automatically to your payment method. Your bank may take several working days to show it. You also receive an email.',
  duration:
    'Your request is completed within 24 hours of the payment being confirmed, and you collect it at the branch you chose. If it is not completed within 24 hours, the amount is refunded automatically.',
  payment:
    'You pay online when you book: choose the service, fill in the form, then pay by card on the payment page. Never type your card details in this chat.',
  booking:
    'To book: open the service page, press the booking button, fill in the form and choose a branch, then pay online. You get a request code to track it. I cannot book for you.',
  servicesTitle: 'Our services are grouped into:',
  servicesHint: 'Browse them from the home page, or ask me about a service by name.',
  contact: 'I cannot connect you to a person, but you are welcome at any of our branches:',
  credentials:
    'Warning: Al-Ramz never asks for passwords, verification codes (such as Absher or Nafath) or card details, not here and not by phone. Do not share them with anyone.',
  personalData:
    'Warning: do not type your personal numbers (mobile, ID or card) or your email here; they are not needed to answer.',
  greeting:
    'Hello! I am the Al-Ramz assistant. Ask me about service prices, required documents, our branches or working hours.',
  thanks: 'You are welcome! Anything else?',
  whichService: 'Which service do you mean? Please type its name.',
  candidates: 'Do you mean one of these services?',
  notUnderstood:
    'Sorry, I did not understand. I can answer questions about service prices and documents, our branches and working hours, payment, refunds and tracking a request. For anything else, you are welcome at any of our branches.',
  suggestions: (example) => [
    example ? `How much is ${example}?` : 'What services do you offer?',
    'Where are your branches?',
    'When is my money refunded?',
  ],
  list: ', ',
};

const TEXT = { ar: AR, en: EN };

export const phrase = (lang, key) => TEXT[lang][key];

// One service: always the name and the price; the documents only when asked (the lists are long, ADR-067); the
// description only when nothing specific was asked.
export function serviceAnswer(lang, service, { documents, summary }) {
  const t = TEXT[lang];
  const price = service.price ? service.price[lang] : t.noPrice;
  const lines = [service.name, `${t.price}: ${price}`];
  if (documents && service.documents.length > 0) {
    lines.push(`${t.documents}:`, ...service.documents.map((doc) => `- ${doc}`));
  } else if (documents) {
    lines.push(t.noDocuments);
  }
  if (summary && service.description) lines.push(service.description);
  lines.push(t.bookHint);
  return lines.join('\n');
}

function branchLines(lang, branches, withAddress) {
  const t = TEXT[lang];
  if (branches.length === 0) return [t.noBranches];
  return branches.map((b) =>
    withAddress
      ? `- ${b.name}: ${b.address}${t.list}${t.hoursLabel}: ${b.hours[lang]}`
      : `- ${b.name}: ${b.hours[lang]}`,
  );
}

// A general topic (TOPIC_ORDER in chat.policy.js) as text.
export function topicAnswer(lang, topic, knowledge) {
  const t = TEXT[lang];
  switch (topic) {
    case 'branches':
      return [t.branchesTitle, ...branchLines(lang, knowledge.branches, true)].join('\n');
    case 'hours':
      return [t.hoursTitle, ...branchLines(lang, knowledge.branches, false)].join('\n');
    case 'contact':
      return [t.contact, ...branchLines(lang, knowledge.branches, true)].join('\n');
    case 'services':
      return [t.servicesTitle, knowledge.categories.join(t.list), t.servicesHint].join('\n');
    default:
      return t[topic];
  }
}

export function suggestions(lang, knowledge) {
  return TEXT[lang].suggestions(knowledge.services[0]?.name);
}
