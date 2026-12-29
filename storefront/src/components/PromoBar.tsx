import Link from "next/link";
import type { Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import type { ActiveOffer } from "@/lib/catalog";
import type { StoreSettings } from "@/lib/orders";

export function PromoBar({
  lang,
  settings,
  liveOffer,
}: {
  lang: Lang;
  settings: StoreSettings;
  liveOffer: ActiveOffer | null;
}) {
  const dict = getDict(lang);

  if (liveOffer) {
    const title =
      (lang === "ar"
        ? liveOffer.banner_title_ar || liveOffer.name_ar
        : liveOffer.banner_title_en || liveOffer.name_en) || liveOffer.name_en;
    const badge =
      liveOffer.discount_type === "percent"
        ? lang === "ar"
          ? `خصم ${liveOffer.discount_value}%`
          : `${liveOffer.discount_value}% off`
        : lang === "ar"
        ? `خصم QAR ${liveOffer.discount_value}`
        : `QAR ${liveOffer.discount_value} off`;
    return (
      <div className="promo-bar" role="region" aria-label={dict.offersTitle}>
        <span>
          {badge} — {title}
        </span>
        <Link href={`/${lang}/offers`}>{dict.viewOffers}</Link>
      </div>
    );
  }

  if (!settings.promo_bar_enabled) return null;
  const text = lang === "ar" ? settings.promo_bar_ar : settings.promo_bar_en;
  if (!text) return null;

  return (
    <div className="promo-bar" role="region" aria-label={text}>
      <span>{text}</span>
    </div>
  );
}
