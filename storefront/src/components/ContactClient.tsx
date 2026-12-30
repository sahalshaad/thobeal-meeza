"use client";

import React, { useMemo, useState } from "react";
import { SITE, whatsappUrl, type Lang } from "@/lib/site";

interface FaqItem {
  id: string;
  cat: "tailoring" | "fabrics" | "visits";
  q_en: string;
  a_en: string;
  q_ar: string;
  a_ar: string;
}

const FAQS: FaqItem[] = [
  {
    id: "own-fabric",
    cat: "fabrics",
    q_en: "Can I bring my own fabric for tailoring?",
    a_en: "Yes. Bring your own cloth along with your chosen design or reference photo to our Al Aziziya atelier, and we handle measurements, cutting, stitching, and finishing.",
    q_ar: "هل يمكنني إحضار قماشي الخاص للتفصيل؟",
    a_ar: "نعم بالتأكيد. أحضري قماشك مع التصميم المختار أو صورة مرجعية إلى دارنا في العزيزية، ونتولى أخذ المقاسات والقص والخياطة والتشطيب.",
  },
  {
    id: "shop-fabric",
    cat: "fabrics",
    q_en: "Do you also provide fabrics in the shop?",
    a_en: "Yes. You can browse our curated fabric options online or visit us in Al Aziziya to see colors and textures in person before confirming your order.",
    q_ar: "هل تتوفر أقمشة لديكم في الدار؟",
    a_ar: "نعم. يمكنك استعراض خيارات الأقمشة على الموقع أو زيارة فرعنا في العزيزية لمعاينة الألوان والخامات مباشرة قبل تأكيد الطلب.",
  },
  {
    id: "stitching-time",
    cat: "tailoring",
    q_en: "How long does custom stitching take?",
    a_en: "Most custom thobes and dresses take around 5–10 days depending on embroidery and finishing details. Each design listing notes its estimated stitching time.",
    q_ar: "كم تستغرق مدة التفصيل؟",
    a_ar: "تستغرق معظم الأثواب والفساتين من 5 إلى 10 أيام تقريباً حسب تفاصيل التطريز والتشطيب، وتظهر المدة التقريبية في صفحة كل تصميم.",
  },
  {
    id: "saved-measurements",
    cat: "tailoring",
    q_en: "Do I need to be measured every time I order?",
    a_en: "No. Once we take your measurements inside our atelier, we keep them saved on file for your future orders — unless you want any fit adjustments.",
    q_ar: "هل أحتاج لأخذ المقاسات في كل طلب؟",
    a_ar: "لا. بعد أخذ مقاساتك في الدار نحفظها لدينا لطلباتك القادمة، ويمكن تعديلها في أي وقت عند رغبتك.",
  },
  {
    id: "alterations",
    cat: "tailoring",
    q_en: "Do you offer fittings and alterations?",
    a_en: "Yes. We schedule fitting trials before final pickup so any adjustments can be completed cleanly inside the atelier.",
    q_ar: "هل توفرون بروفات وتعديلات على القطع؟",
    a_ar: "نعم. نحدد موعداً للبروفة قبل الاستلام النهائي لإجراء أي تعديلات مطلوبة بعناية داخل الدار.",
  },
  {
    id: "track-order",
    cat: "visits",
    q_en: "How can I check my order status?",
    a_en: "Use the Track Order page with your order number and the phone number registered with us to see live progress.",
    q_ar: "كيف يمكنني متابعة حالة طلبي؟",
    a_ar: "يمكنك استخدام صفحة تتبع الطلب عبر إدخال رقم الطلب ورقم الجوال المسجل معنا للاطلاع على الحالة مباشرة.",
  },
  {
    id: "hours-location",
    cat: "visits",
    q_en: "Where is the atelier located and what are your hours?",
    a_en: `We are at ${SITE.addressEn}. Open Saturday–Thursday, 10:00 AM – 10:00 PM, and Friday, 4:00 PM – 10:00 PM.`,
    q_ar: "أين يقع موقع الدار وما هي أوقات العمل؟",
    a_ar: `موقعنا في ${SITE.addressAr}. أوقات العمل: السبت–الخميس من 10:00 صباحاً حتى 10:00 مساءً، والجمعة من 4:00 عصراً حتى 10:00 مساءً.`,
  },
];

export function ContactFormCard({ lang }: { lang: Lang }) {
  const isAr = lang === "ar";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [service, setService] = useState(isAr ? "تفصيل حسب الطلب" : "Custom Tailoring");
  const [fabric, setFabric] = useState(isAr ? "سأحضر قماشي الخاص" : "Bring my own fabric");
  const [preferredDate, setPreferredDate] = useState("");
  const [message, setMessage] = useState("");
  const [sentHint, setSentHint] = useState(false);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = [
      isAr ? `رسالة من صفحة التواصل — ${SITE.legalAr}` : `Contact Form Enquiry — ${SITE.legalEn}`,
      `${isAr ? "الاسم" : "Name"}: ${name.trim()}`,
      `${isAr ? "الجوال / واتساب" : "Phone"}: ${phone.trim()}`,
      `${isAr ? "الخدمة" : "Service"}: ${service}`,
      `${isAr ? "القماش" : "Fabric"}: ${fabric}`,
      preferredDate ? `${isAr ? "التاريخ المفضل" : "Preferred date"}: ${preferredDate}` : "",
      message.trim() ? `${isAr ? "التفاصيل" : "Message"}: ${message.trim()}` : "",
    ].filter(Boolean);
    window.open(whatsappUrl(lines.join("\n")), "_blank", "noopener,noreferrer");
    setSentHint(true);
  };

  return (
    <div className="ct-form-card">
      <div className="ct-form-top-accent" aria-hidden="true" />
      <form className="ct-form" onSubmit={onSubmit}>
        <div className="ct-form-grid">
          <div className="ct-field">
            <label htmlFor="ct-name">{isAr ? "الاسم الكامل *" : "Full Name *"}</label>
            <input
              id="ct-name"
              required
              maxLength={100}
              placeholder={isAr ? "أدخلي اسمك" : "Enter your name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="ct-field">
            <label htmlFor="ct-phone">{isAr ? "الجوال / واتساب *" : "Phone / WhatsApp *"}</label>
            <input
              id="ct-phone"
              type="tel"
              dir="ltr"
              required
              maxLength={24}
              placeholder="+974 55xx xxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          <div className="ct-field">
            <label htmlFor="ct-service">{isAr ? "نوع الطلب" : "Service"}</label>
            <select id="ct-service" value={service} onChange={(e) => setService(e.target.value)}>
              {isAr ? (
                <>
                  <option value="تفصيل حسب الطلب">تفصيل حسب الطلب</option>
                  <option value="أخذ المقاسات والبروفة">أخذ المقاسات والبروفة</option>
                  <option value="تعديل قطعة">تعديل قطعة</option>
                  <option value="استفسار عن الأقمشة">استفسار عن الأقمشة</option>
                </>
              ) : (
                <>
                  <option value="Custom Tailoring">Custom Tailoring</option>
                  <option value="Measurements & Fitting">Measurements &amp; Fitting</option>
                  <option value="Alteration">Alteration</option>
                  <option value="Fabric Enquiry">Fabric Enquiry</option>
                </>
              )}
            </select>
          </div>

          <div className="ct-field">
            <label htmlFor="ct-fabric">{isAr ? "خيار القماش" : "Fabric Option"}</label>
            <select id="ct-fabric" value={fabric} onChange={(e) => setFabric(e.target.value)}>
              {isAr ? (
                <>
                  <option value="سأحضر قماشي الخاص">سأحضر قماشي الخاص</option>
                  <option value="أرغب في قماش من الدار">أرغب في قماش من الدار</option>
                  <option value="لم أقرر بعد">لم أقرر بعد</option>
                </>
              ) : (
                <>
                  <option value="Bring my own fabric">Bring my own fabric</option>
                  <option value="Choose shop fabric">Choose shop fabric</option>
                  <option value="Not sure yet">Not sure yet</option>
                </>
              )}
            </select>
          </div>

          <div className="ct-field ct-field--full">
            <label htmlFor="ct-date">{isAr ? "الموعد أو تاريخ المناسبة (اختياري)" : "Preferred Date / Occasion (optional)"}</label>
            <input
              id="ct-date"
              type="date"
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
            />
          </div>

          <div className="ct-field ct-field--full">
            <label htmlFor="ct-msg">{isAr ? "تفاصيل التصميم أو الرسالة *" : "Message *"}</label>
            <textarea
              id="ct-msg"
              rows={4}
              required
              maxLength={800}
              placeholder={
                isAr
                  ? "اكتبي تفاصيل التصميم أو المقاسات أو أي استفسار…"
                  : "Tell us about your design idea, fabric, or preferred visit time…"
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
        </div>

        <button type="submit" className="ct-submit-btn">
          <span>{isAr ? "إرسال عبر واتساب" : "Send via WhatsApp"}</span>
          <span aria-hidden="true">{isAr ? "←" : "→"}</span>
        </button>

        <p className="ct-form-note">
          {sentHint
            ? isAr
              ? "تم تجهيز رسالتك في واتساب — يمكنك أيضاً إرفاق صورة التصميم مباشرة داخل المحادثة."
              : "WhatsApp opened with your enquiry — feel free to attach design reference photos directly in the chat."
            : isAr
            ? "يفتح واتساب مباشرة مع تفاصيل رسالتك لتسهيل إرسال صور التصميم."
            : "Opens WhatsApp with your details filled in, making it easy to attach design photos."}
        </p>
      </form>
    </div>
  );
}

export function ContactFaqSection({ lang }: { lang: Lang }) {
  const isAr = lang === "ar";
  const tabs: Array<{ key: "all" | FaqItem["cat"]; label: string }> = [
    { key: "all", label: isAr ? "الكل" : "All" },
    { key: "tailoring", label: isAr ? "التفصيل" : "Tailoring" },
    { key: "fabrics", label: isAr ? "الأقمشة" : "Fabrics" },
    { key: "visits", label: isAr ? "الزيارة والطلبات" : "Visits" },
  ];

  const [activeTab, setActiveTab] = useState<"all" | FaqItem["cat"]>("all");
  const [openId, setOpenId] = useState<string>(FAQS[0].id);

  const visible = useMemo(
    () => (activeTab === "all" ? FAQS : FAQS.filter((f) => f.cat === activeTab)),
    [activeTab]
  );

  return (
    <section className="ct-section" id="contact-faq">
      <div className="container">
        <div className="ct-faq-head">
          <div>
            <p className="lux-label">{isAr ? "الأسئلة الشائعة" : "FAQs"}</p>
            <h2 className="ct-faq-title">
              {isAr ? "إجابات سريعة قبل زيارتك" : "Frequently Asked Questions"}
            </h2>
          </div>

          <div className="lux-filter-pills" role="tablist" aria-label={isAr ? "تصنيف الأسئلة" : "FAQ categories"}>
            {tabs.map((tab) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`lux-tab-pill${selected ? " is-active" : ""}`}
                  onClick={() => {
                    setActiveTab(tab.key);
                    const first = tab.key === "all" ? FAQS[0] : FAQS.find((f) => f.cat === tab.key);
                    if (first) setOpenId(first.id);
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ct-faq-list">
          {visible.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id} className={`ct-faq-item${isOpen ? " is-open" : ""}`}>
                <button
                  type="button"
                  className="ct-faq-q"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item.id}`}
                  onClick={() => setOpenId(isOpen ? "" : item.id)}
                >
                  <span>{isAr ? item.q_ar : item.q_en}</span>
                  <svg
                    className="ct-faq-chev"
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    aria-hidden="true"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                {isOpen ? (
                  <div id={`faq-panel-${item.id}`} className="ct-faq-a">
                    <p>{isAr ? item.a_ar : item.a_en}</p>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
