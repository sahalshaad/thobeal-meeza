"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { SITE, formatQar, type Lang } from "@/lib/site";
import { getDict } from "@/lib/i18n";
import {
  CHECKOUT_ADDRESS_KEY,
  QATAR_AREAS,
  buildOrderWhatsAppUrl,
  computeDeliveryFee,
  createOnlineOrder,
  fetchStoreSettingsClient,
  safeGoogleMapsUrl,
  type FulfillmentType,
  type OnlineOrderResult,
  type SavedCheckoutAddress,
  type StoreSettings,
} from "@/lib/orders";
import { useCart } from "./CartProvider";

export function CheckoutClient({ lang, initialSettings }: { lang: Lang; initialSettings: StoreSettings }) {
  const dict = getDict(lang);
  const searchParams = useSearchParams();
  const preferWhatsapp = searchParams?.get("channel") === "whatsapp";

  const { items, netSubtotal, savings, hasPendingPrice, hydrated, clearCart } = useCart();
  const [settings, setSettings] = useState<StoreSettings>(initialSettings);

  const defaultFulfill: FulfillmentType = initialSettings.pickup_enabled
    ? "pickup"
    : initialSettings.cod_enabled
    ? "cod"
    : "pickup";
  const [fulfillment, setFulfillment] = useState<FulfillmentType>(defaultFulfill);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [area, setArea] = useState("");
  const [zoneNo, setZoneNo] = useState("");
  const [streetNo, setStreetNo] = useState("");
  const [buildingNo, setBuildingNo] = useState("");
  const [flatNo, setFlatNo] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [notes, setNotes] = useState("");

  const [pinning, setPinning] = useState(false);
  const [pinMsg, setPinMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [submitting, setSubmitting] = useState<"web" | "whatsapp" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ order: OnlineOrderResult; waHref: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchStoreSettingsClient()
      .then((fresh) => {
        setSettings(fresh);
        setFulfillment((prev) => {
          if (prev === "pickup" && !fresh.pickup_enabled && fresh.cod_enabled) return "cod";
          if (prev === "cod" && !fresh.cod_enabled && fresh.pickup_enabled) return "pickup";
          return prev;
        });
      })
      .catch(() => {});

    try {
      const raw = window.localStorage.getItem(CHECKOUT_ADDRESS_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SavedCheckoutAddress>;
        if (saved.customer_name) setCustomerName(saved.customer_name);
        if (saved.customer_phone) setCustomerPhone(saved.customer_phone);
        if (saved.area) setArea(saved.area);
        if (saved.zone_no) setZoneNo(saved.zone_no);
        if (saved.street_no) setStreetNo(saved.street_no);
        if (saved.building_no) setBuildingNo(saved.building_no);
        if (saved.flat_no) setFlatNo(saved.flat_no);
        if (saved.map_url) setMapUrl(saved.map_url);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const deliveryFee = computeDeliveryFee(netSubtotal, fulfillment, settings, hasPendingPrice);
  const displayTotal = netSubtotal + deliveryFee;

  const handlePinLocation = () => {
    if (!navigator.geolocation) {
      setPinMsg({ text: dict.pinError, error: true });
      return;
    }
    setPinning(true);
    setPinMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setMapUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setPinMsg({ text: dict.pinSaved });
        setPinning(false);
      },
      () => {
        setPinMsg({ text: dict.pinError, error: true });
        setPinning(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (channel: "web" | "whatsapp") => {
    setErrorMsg(null);
    if (items.length === 0) {
      setErrorMsg(dict.checkoutEmpty);
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      setErrorMsg(lang === "ar" ? "يُرجى إدخال الاسم ورقم الجوال." : "Please enter your name and phone number.");
      return;
    }
    if (fulfillment === "cod" && (!area.trim() || !streetNo.trim() || !buildingNo.trim())) {
      setErrorMsg(
        lang === "ar"
          ? "يُرجى تحديد المنطقة ورقم الشارع ورقم المبنى للتوصيل."
          : "Please fill in Area, Street #, and Building # for delivery."
      );
      return;
    }
    if (fulfillment === "cod" && mapUrl.trim() && !safeGoogleMapsUrl(mapUrl)) {
      setErrorMsg(
        lang === "ar"
          ? "يُرجى إدخال رابط خرائط قوقل صحيح يبدأ بـ https://"
          : "Please paste a valid https:// Google Maps link."
      );
      return;
    }

    setSubmitting(channel);
    try {
      try {
        const toSave: SavedCheckoutAddress = {
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim(),
          area: area.trim(),
          zone_no: zoneNo.trim(),
          street_no: streetNo.trim(),
          building_no: buildingNo.trim(),
          flat_no: flatNo.trim(),
          map_url: safeGoogleMapsUrl(mapUrl),
        };
        window.localStorage.setItem(CHECKOUT_ADDRESS_KEY, JSON.stringify(toSave));
      } catch {
        // ignore
      }

      const { data, error } = await createOnlineOrder({
        channel,
        fulfillment_type: fulfillment,
        customer_name: customerName,
        customer_phone: customerPhone,
        area,
        zone_no: zoneNo,
        street_no: streetNo,
        building_no: buildingNo,
        flat_no: flatNo,
        map_url: mapUrl,
        notes,
        items: items.map((i) => ({ product_id: i.productId, size: i.size, quantity: i.qty })),
      });

      if (error || !data) {
        setErrorMsg(error || dict.orderError);
        return;
      }

      const waHref = buildOrderWhatsAppUrl(data, lang);
      clearCart();
      setConfirmed({ order: data, waHref });

      if (channel === "whatsapp") {
        // Attempt auto-open; confirmation card always shows an instant button if blocked
        window.open(waHref, "_blank", "noopener,noreferrer");
      }
    } catch {
      setErrorMsg(dict.orderError);
    } finally {
      setSubmitting(null);
    }
  };

  if (confirmed) {
    const { order, waHref } = confirmed;
    return (
      <div className="ecom-card confirm-card">
        <div className="confirm-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.2">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <p style={{ margin: "0 0 0.25rem", fontSize: "0.82rem", color: "var(--olive)", fontWeight: 500 }}>
          {dict.orderConfirmedEyebrow}
        </p>
        <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.45rem", fontWeight: 500 }}>{dict.orderConfirmedTitle}</h2>
        <p style={{ margin: 0, color: "var(--ink-muted)", fontSize: "0.9rem" }}>{dict.orderConfirmedSub}</p>

        <div className="order-ref-box">
          <span style={{ fontWeight: 400, color: "var(--ink-muted)", fontSize: "0.82rem" }}>{dict.orderNumberLabel}:</span>
          <span dir="ltr">{order.order_number}</span>
          <button
            type="button"
            className="btn-outline btn-sm"
            style={{ minHeight: 32, padding: "0.2rem 0.7rem" }}
            onClick={() => {
              navigator.clipboard?.writeText(order.order_number);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? dict.copiedLabel : dict.copyOrderNumber}
          </button>
        </div>

        <div style={{ textAlign: "start", marginTop: "1.25rem", padding: "1rem", borderRadius: 12, background: "var(--bg-soft)" }}>
          <div className="summary-row">
            <span>{dict.fulfillmentHeading}</span>
            <strong>{order.fulfillment_type === "pickup" ? dict.pickupOptionTitle : dict.codOptionTitle}</strong>
          </div>
          {order.fulfillment_type === "cod" ? (
            <div className="summary-row">
              <span>{dict.deliveryAddressHeading}</span>
              <span>{[order.area, order.zone_street_building].filter(Boolean).join(" · ")}</span>
            </div>
          ) : (
            <div className="summary-row">
              <span>{dict.contactTitle}</span>
              <span>{lang === "ar" ? SITE.addressAr : SITE.addressEn}</span>
            </div>
          )}
          <div className="summary-row summary-row--total">
            <span>{dict.bagTotal}</span>
            <strong className="tabular" dir="ltr">
              {order.has_pending_price && order.total_qar === 0 ? dict.askForPrice : formatQar(order.total_qar, lang)}
            </strong>
          </div>
          {order.has_pending_price ? (
            <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "var(--ink-muted)" }}>{dict.bagPendingPriceNote}</p>
          ) : null}
        </div>

        <div className="confirm-actions">
          <a href={waHref} target="_blank" rel="noopener noreferrer" className="btn-whatsapp">
            {dict.openWhatsappNow}
          </a>
          <Link href={`/${lang}/orders?ref=${encodeURIComponent(order.order_number)}`} className="btn-solid">
            {dict.trackThisOrder}
          </Link>
          <Link href={`/${lang}/shop`} className="btn-outline">
            {dict.bagContinue}
          </Link>
        </div>
      </div>
    );
  }

  if (!hydrated) {
    return <p style={{ color: "var(--ink-muted)" }}>{dict.checkoutTitle}…</p>;
  }

  if (items.length === 0) {
    return (
      <div className="ecom-card" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
        <p style={{ margin: "0 0 1.25rem", color: "var(--ink-muted)" }}>{dict.checkoutEmpty}</p>
        <Link href={`/${lang}/shop`} className="btn-solid">
          {dict.browseAll}
        </Link>
      </div>
    );
  }

  const feeBadge =
    settings.free_delivery_min_qar !== null && !hasPendingPrice && netSubtotal >= settings.free_delivery_min_qar
      ? dict.bagFree
      : formatQar(settings.cod_fee_qar, lang);

  return (
    <div className="ecom-layout">
      <div className="ecom-card checkout-form">
        <h2 className="ecom-card-title">{dict.fulfillmentHeading}</h2>
        <div className="fulfill-grid" role="radiogroup" aria-label={dict.fulfillmentHeading}>
          <button
            type="button"
            role="radio"
            aria-checked={fulfillment === "pickup"}
            disabled={!settings.pickup_enabled}
            className={`fulfill-card${fulfillment === "pickup" ? " is-active" : ""}`}
            onClick={() => setFulfillment("pickup")}
          >
            <p className="fulfill-title">
              <span>{dict.pickupOptionTitle}</span>
              <span className="fulfill-price">{dict.bagFree}</span>
            </p>
            <p className="fulfill-sub">{settings.pickup_enabled ? dict.pickupOptionSub : dict.pickupUnavailable}</p>
            {settings.pickup_enabled ? (
              <p className="fulfill-sub" style={{ marginTop: "0.25rem" }}>
                {lang === "ar" ? settings.pickup_hours_ar : settings.pickup_hours_en}
              </p>
            ) : null}
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={fulfillment === "cod"}
            disabled={!settings.cod_enabled}
            className={`fulfill-card${fulfillment === "cod" ? " is-active" : ""}`}
            onClick={() => setFulfillment("cod")}
          >
            <p className="fulfill-title">
              <span>{dict.codOptionTitle}</span>
              <span className="fulfill-price" dir="ltr">
                {feeBadge}
              </span>
            </p>
            <p className="fulfill-sub">{settings.cod_enabled ? dict.codOptionSub : dict.codUnavailable}</p>
          </button>
        </div>

        <h2 className="ecom-card-title" style={{ marginTop: "1.5rem" }}>
          {dict.contactDetailsHeading}
        </h2>
        <div className="field-grid field-grid--2">
          <div className="field">
            <label htmlFor="co-name">{dict.yourName} *</label>
            <input
              id="co-name"
              required
              maxLength={100}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="co-phone">{dict.yourPhone} *</label>
            <input
              id="co-phone"
              type="tel"
              dir="ltr"
              required
              maxLength={24}
              placeholder="+974 55xx xxxx"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
          </div>
        </div>

        {fulfillment === "cod" ? (
          <div style={{ marginTop: "1.5rem" }}>
            <h2 className="ecom-card-title">{dict.deliveryAddressHeading}</h2>
            <div className="field-grid field-grid--2">
              <div className="field">
                <label htmlFor="co-area">{dict.areaLabel} *</label>
                <select id="co-area" required value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value="">{dict.selectArea}</option>
                  {QATAR_AREAS.map((a) => (
                    <option key={a.value} value={a.value}>
                      {lang === "ar" ? a.ar : a.en}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="co-zone">{dict.zoneLabel}</label>
                <input
                  id="co-zone"
                  dir="ltr"
                  maxLength={20}
                  placeholder="55"
                  value={zoneNo}
                  onChange={(e) => setZoneNo(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="co-street">{dict.streetLabel} *</label>
                <input
                  id="co-street"
                  dir="ltr"
                  required
                  maxLength={40}
                  placeholder="230"
                  value={streetNo}
                  onChange={(e) => setStreetNo(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="co-bldg">{dict.buildingLabel} *</label>
                <input
                  id="co-bldg"
                  dir="ltr"
                  required
                  maxLength={40}
                  placeholder="14"
                  value={buildingNo}
                  onChange={(e) => setBuildingNo(e.target.value)}
                />
              </div>
            </div>

            <div className="field-grid field-grid--2" style={{ marginTop: "0.75rem" }}>
              <div className="field">
                <label htmlFor="co-flat">{dict.flatLabel}</label>
                <input
                  id="co-flat"
                  maxLength={40}
                  placeholder={lang === "ar" ? "شقة 2 / الدور الأول" : "Apt 2 / 1st floor"}
                  value={flatNo}
                  onChange={(e) => setFlatNo(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="co-map">{dict.mapLinkLabel}</label>
                <input
                  id="co-map"
                  type="url"
                  dir="ltr"
                  maxLength={300}
                  placeholder={dict.mapLinkPlaceholder}
                  value={mapUrl}
                  onChange={(e) => setMapUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="pin-row">
              <button type="button" className="btn-outline btn-sm" disabled={pinning} onClick={handlePinLocation}>
                {pinning ? <span className="btn-spinner" aria-hidden="true" /> : <span aria-hidden="true">📍</span>}
                {pinning ? dict.pinningLocation : dict.pinLocationBtn}
              </button>
              {pinMsg ? (
                <span className={pinMsg.error ? "form-status is-error" : "pin-ok"} style={{ margin: 0 }}>
                  {pinMsg.text}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="field" style={{ marginTop: "1.25rem" }}>
          <label htmlFor="co-notes">{dict.notes}</label>
          <textarea
            id="co-notes"
            maxLength={500}
            placeholder={dict.notesPlaceholder}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <p style={{ margin: "0.75rem 0 0", fontSize: "0.78rem", color: "var(--ink-subtle)" }}>{dict.addressSavedHint}</p>

        {errorMsg ? (
          <p className="form-status is-error" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div className="checkout-actions">
          {preferWhatsapp ? (
            <>
              <button
                type="button"
                className="btn-whatsapp btn-block"
                disabled={Boolean(submitting)}
                onClick={() => handleSubmit("whatsapp")}
              >
                {submitting === "whatsapp" ? <span className="btn-spinner" aria-hidden="true" /> : null}
                {submitting === "whatsapp" ? dict.placingOrder : dict.placeOrderWaBtn}
              </button>
              <button
                type="button"
                className="btn-solid btn-block"
                disabled={Boolean(submitting)}
                onClick={() => handleSubmit("web")}
              >
                {submitting === "web" ? <span className="btn-spinner" aria-hidden="true" /> : null}
                {submitting === "web" ? dict.placingOrder : dict.placeOrderBtn}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-solid btn-block"
                disabled={Boolean(submitting)}
                onClick={() => handleSubmit("web")}
              >
                {submitting === "web" ? <span className="btn-spinner" aria-hidden="true" /> : null}
                {submitting === "web" ? dict.placingOrder : dict.placeOrderBtn}
              </button>
              <button
                type="button"
                className="btn-whatsapp btn-block"
                disabled={Boolean(submitting)}
                onClick={() => handleSubmit("whatsapp")}
              >
                {submitting === "whatsapp" ? <span className="btn-spinner" aria-hidden="true" /> : null}
                {submitting === "whatsapp" ? dict.placingOrder : dict.placeOrderWaBtn}
              </button>
            </>
          )}
        </div>
      </div>

      <aside className="ecom-card">
        <h2 className="ecom-card-title">{dict.bagTitle}</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginBottom: "1rem" }}>
          {items.map((item) => {
            const label = lang === "ar" && item.name_ar ? item.name_ar : item.name;
            return (
              <div
                key={item.key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                  fontSize: "0.86rem",
                  paddingBottom: "0.65rem",
                  borderBottom: "1px solid var(--line)",
                }}
              >
                <span>
                  {label} <span style={{ color: "var(--ink-muted)" }}>({item.size}) × {item.qty}</span>
                </span>
                <strong className="tabular" dir="ltr" style={{ whiteSpace: "nowrap" }}>
                  {item.price === null ? dict.askForPrice : formatQar(item.price * item.qty, lang)}
                </strong>
              </div>
            );
          })}
        </div>

        <div className="summary-row">
          <span>{dict.bagSubtotal}</span>
          <strong className="tabular" dir="ltr">
            {hasPendingPrice && netSubtotal === 0 ? dict.askForPrice : formatQar(netSubtotal, lang)}
          </strong>
        </div>
        {savings > 0 ? (
          <div className="summary-row summary-row--savings">
            <span>{dict.bagSavings}</span>
            <strong className="tabular" dir="ltr">
              −{formatQar(savings, lang)}
            </strong>
          </div>
        ) : null}
        <div className="summary-row">
          <span>{dict.bagDelivery}</span>
          <strong className="tabular" dir={deliveryFee > 0 ? "ltr" : undefined}>
            {deliveryFee === 0 ? dict.bagFree : formatQar(deliveryFee, lang)}
          </strong>
        </div>
        <div className="summary-row summary-row--total">
          <span>{dict.bagTotal}</span>
          <strong className="tabular" dir="ltr">
            {hasPendingPrice && displayTotal === 0 ? dict.askForPrice : formatQar(displayTotal, lang)}
          </strong>
        </div>
        {hasPendingPrice ? (
          <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "var(--ink-muted)" }}>{dict.bagPendingPriceNote}</p>
        ) : null}
      </aside>
    </div>
  );
}
