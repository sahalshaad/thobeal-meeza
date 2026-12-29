/* Print builder for 80mm thermal receipts, A4 invoices (EN / AR / Bilingual) & Code 128 labels */
(() => {
  const SHOP = {
    nameEn: "Thobe Al-Meeza for Women's Sewing",
    nameAr: "الثوب الميزع للخياطة النسائية",
    addrEn: "Building 07, Othman Bin Affan Street, Al Aziziya, Qatar",
    addrAr: "رقم المبنى ٠٧، شارع عثمان بن عفان، العزيزية، قطر",
    cr: "139529",
    phone: "+974 3134 6654",
    email: "thoubalmeeza2020@gmail.com",
  };

  function money(v) {
    const n = Number(v || 0);
    return `QAR ${n.toFixed(2)}`;
  }

  function formatDate(iso) {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleString("en-GB", {
      timeZone: "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function buildReceiptHtml(sale, opts = {}) {
    const mode = opts.format || "80mm"; // '80mm' | 'a4'
    const lang = opts.lang || "bilingual"; // 'en' | 'ar' | 'bilingual'
    const returns = Array.isArray(opts.returns) ? opts.returns : [];
    const dir = lang === "ar" ? "rtl" : "ltr";

    const title =
      lang === "ar"
        ? `<h2>${esc(SHOP.nameAr)}</h2><p>${esc(SHOP.addrAr)}</p>`
        : lang === "en"
        ? `<h2>${esc(SHOP.nameEn)}</h2><p>${esc(SHOP.addrEn)}</p>`
        : `<h2>${esc(SHOP.nameEn)}</h2><h3 dir="rtl">${esc(SHOP.nameAr)}</h3><p>${esc(SHOP.addrEn)}<br><span dir="rtl">${esc(SHOP.addrAr)}</span></p>`;

    const lbl = {
      receipt: lang === "ar" ? "رقم الفاتورة" : lang === "en" ? "Receipt No" : "Receipt / الفاتورة",
      date: lang === "ar" ? "التاريخ" : lang === "en" ? "Date" : "Date / التاريخ",
      cashier: lang === "ar" ? "الكاشير" : lang === "en" ? "Cashier" : "Cashier / الكاشير",
      customer: lang === "ar" ? "العميلة" : lang === "en" ? "Customer" : "Customer / العميلة",
      item: lang === "ar" ? "الصنف" : lang === "en" ? "Item" : "Item / الصنف",
      qty: lang === "ar" ? "الكمية" : lang === "en" ? "Qty" : "Qty",
      price: lang === "ar" ? "المبلغ" : lang === "en" ? "Amount" : "Amount",
      subtotal: lang === "ar" ? "المجموع الفرعي" : lang === "en" ? "Subtotal" : "Subtotal / المجموع",
      discount: lang === "ar" ? "الخصم" : lang === "en" ? "Discount" : "Discount / الخصم",
      total: lang === "ar" ? "الإجمالي" : lang === "en" ? "TOTAL" : "TOTAL / الإجمالي",
      payment: lang === "ar" ? "طريقة الدفع" : lang === "en" ? "Payment" : "Payment / الدفع",
      cash: lang === "ar" ? "نقداً" : lang === "en" ? "Cash" : "Cash / نقداً",
      card:
        lang === "ar"
          ? "بطاقة (جهاز مستقل)"
          : lang === "en"
          ? "Card (external terminal)"
          : "Card / بطاقة (terminal)",
      thanks:
        lang === "ar"
          ? "شكراً لزيارتكم الثوب الميزع"
          : lang === "en"
          ? "Thank you for shopping with Thobe Al-Meeza"
          : "Thank you for visiting · شكراً لزيارتكم",
      cancelled:
        lang === "ar"
          ? "فاتورة ملغاة"
          : lang === "en"
          ? "CANCELLED BILL"
          : "CANCELLED / فاتورة ملغاة",
    };

    const items = Array.isArray(sale.items) ? sale.items : [];
    const rows = items
      .map((it) => {
        const hasOffer =
          it.original_unit_price !== undefined &&
          it.original_unit_price !== null &&
          Number(it.original_unit_price) > Number(it.unit_price);
        const offerLine = hasOffer
          ? `<br><small dir="ltr">Was ${money(it.original_unit_price)}${it.offer_name || it.offer_name_snapshot ? ` · ${esc(it.offer_name || it.offer_name_snapshot)}` : ""}${it.moci_licence_no || it.moci_licence_snapshot ? ` · Lic: ${esc(it.moci_licence_no || it.moci_licence_snapshot)}` : ""}</small>`
          : "";
        return `<tr>
          <td><strong>${esc(it.name || it.product_name_snapshot)}</strong> (${esc(it.size || it.size_snapshot)})${offerLine}${it.returned_qty > 0 ? `<br><small>Returned: ${Number(it.returned_qty)}</small>` : ""}</td>
          <td style="text-align:center">${Number(it.qty)}</td>
          <td style="text-align:end" dir="ltr">${money(it.line_total)}</td>
        </tr>`;
      })
      .join("");

    const returnsHtml = returns.length
      ? `<div class="pr-section">
          <strong>${lang === "ar" ? "المرتجعات" : "Returns"}</strong>
          ${returns
            .map(
              (r) => `<div class="pr-kv"><span>${esc(r.return_no)} (${esc(r.refund_method)})</span><span dir="ltr">-${money(r.refund_amount)}</span></div><small>${esc(r.reason)}</small>`
            )
            .join("")}
        </div>`
      : "";

    const barcodeSvg = window.CODE128 ? window.CODE128.svg(sale.receipt_no, { height: 34, moduleWidth: 1.3 }) : "";

    return `
      <div class="pr-doc pr-doc--${mode}" dir="${dir}">
        <div class="pr-head">
          ${title}
          <p dir="ltr">C.R. ${esc(SHOP.cr)} · ${esc(SHOP.phone)}<br>${esc(SHOP.email)}</p>
          ${sale.status === "cancelled" ? `<div class="pr-stamp">${lbl.cancelled}<br><small>${esc(sale.cancel_reason || "")}</small></div>` : ""}
        </div>

        <div class="pr-meta">
          <div class="pr-kv"><span>${lbl.receipt}</span><strong dir="ltr">${esc(sale.receipt_no)}</strong></div>
          <div class="pr-kv"><span>${lbl.date}</span><span dir="ltr">${esc(formatDate(sale.created_at))}</span></div>
          <div class="pr-kv"><span>${lbl.cashier}</span><span>${esc(sale.cashier_name || "Staff")}</span></div>
          ${sale.customer_name ? `<div class="pr-kv"><span>${lbl.customer}</span><span>${esc(sale.customer_name)}${sale.customer_phone ? ` · <span dir="ltr">${esc(sale.customer_phone)}</span>` : ""}</span></div>` : ""}
        </div>

        <table class="pr-table">
          <thead><tr><th>${lbl.item}</th><th style="text-align:center">${lbl.qty}</th><th style="text-align:end">${lbl.price}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>

        <div class="pr-totals">
          <div class="pr-kv"><span>${lbl.subtotal}</span><span dir="ltr">${money(sale.subtotal)}</span></div>
          <div class="pr-kv"><span>${lbl.discount}</span><span dir="ltr">${money(sale.discount_amount)}</span></div>
          <div class="pr-kv pr-total"><strong>${lbl.total}</strong><strong dir="ltr">${money(sale.total)}</strong></div>
          <div class="pr-kv"><span>${lbl.payment}</span><span>${sale.payment_method === "card" ? lbl.card : lbl.cash}${sale.payment_note ? ` (${esc(sale.payment_note)})` : ""}</span></div>
        </div>

        ${returnsHtml}

        <div class="pr-foot">
          ${barcodeSvg}
          <p>${lbl.thanks}</p>
        </div>
      </div>`;
  }

  function buildLabelsHtml(labels, opts = {}) {
    const mode = opts.format || "thermal-40x30"; // 'thermal-40x30' | 'thermal-50x25' | 'a4-grid'
    const items = [];
    for (const l of labels) {
      const copies = Math.max(0, Math.min(100, Number(l.copies) || 0));
      for (let i = 0; i < copies; i++) {
        const svg = window.CODE128 ? window.CODE128.svg(l.barcode, { height: mode === "thermal-50x25" ? 28 : 34, moduleWidth: 1.35 }) : "";
        items.push(`
          <div class="pr-label pr-label--${mode}">
            <div class="pr-label-shop">THOBE AL-MEEZA</div>
            <div class="pr-label-name">${esc(l.name)}</div>
            <div class="pr-label-meta"><span>Size: ${esc(l.size)}</span><strong dir="ltr">${l.price !== null && l.price !== undefined && l.price !== "" ? money(l.price) : ""}</strong></div>
            <div class="pr-label-code">${svg}</div>
          </div>`);
      }
    }
    return `<div class="pr-labels pr-labels--${mode}">${items.join("")}</div>`;
  }

  function setPageStyle(css) {
    let styleEl = document.getElementById("pos-page-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "pos-page-style";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  function triggerPrint(html, pageCss) {
    const root = document.getElementById("print-root");
    if (!root) return;
    setPageStyle(pageCss);
    root.innerHTML = html;
    root.hidden = false;
    window.setTimeout(() => {
      window.print();
    }, 60);
  }

  function printReceipt(sale, opts = {}) {
    const mode = opts.format || "80mm";
    const css =
      mode === "a4"
        ? "@page { size: A4; margin: 14mm; }"
        : "@page { size: 80mm auto; margin: 2mm; }";
    triggerPrint(buildReceiptHtml(sale, opts), css);
  }

  function printLabels(labels, opts = {}) {
    const mode = opts.format || "thermal-40x30";
    const css =
      mode === "a4-grid"
        ? "@page { size: A4; margin: 8mm; }"
        : mode === "thermal-50x25"
        ? "@page { size: 50mm 25mm; margin: 1mm; }"
        : "@page { size: 40mm 30mm; margin: 1mm; }";
    triggerPrint(buildLabelsHtml(labels, opts), css);
  }

  function buildPayslipHtml(record, emp = {}, opts = {}) {
    const lang = opts.lang || "bilingual";
    const dir = lang === "ar" ? "rtl" : "ltr";
    const head =
      lang === "ar"
        ? `<h2>${esc(SHOP.nameAr)}</h2><p>${esc(SHOP.addrAr)}</p><h3>قسيمة راتب</h3>`
        : lang === "en"
        ? `<h2>${esc(SHOP.nameEn)}</h2><p>${esc(SHOP.addrEn)}</p><h3>PAYSLIP</h3>`
        : `<h2>${esc(SHOP.nameEn)}</h2><h3 dir="rtl">${esc(SHOP.nameAr)}</h3><p>PAYSLIP / قسيمة راتب</p>`;

    return `
      <div class="pr-doc pr-doc--a4" dir="${dir}">
        <div class="pr-head">${head}</div>
        <div class="pr-meta">
          <div class="pr-kv"><span>${lang === "ar" ? "الموظف" : "Employee / الموظف"}</span><strong>${esc(emp.display_name || record.employee_name || "—")}</strong></div>
          <div class="pr-kv"><span>${lang === "ar" ? "المسمى / الدور" : "Role / الدور"}</span><span>${esc(emp.job_title || emp.role || "—")}</span></div>
          <div class="pr-kv"><span>${lang === "ar" ? "فترة الراتب" : "Pay Period / الفترة"}</span><span dir="ltr">${esc(record.pay_period)}</span></div>
          <div class="pr-kv"><span>${lang === "ar" ? "الحالة" : "Status / الحالة"}</span><span style="text-transform:uppercase">${esc(record.payment_status)}</span></div>
          <div class="pr-kv"><span>${lang === "ar" ? "طريقة الدفع" : "Method / الطريقة"}</span><span>${esc(String(record.payment_method || "").replace("_", " "))}</span></div>
          ${record.payment_date ? `<div class="pr-kv"><span>${lang === "ar" ? "تاريخ الدفع" : "Paid Date / تاريخ الدفع"}</span><span dir="ltr">${esc(record.payment_date)}</span></div>` : ""}
        </div>
        <table class="pr-table">
          <thead><tr><th>${lang === "ar" ? "البند" : "Description / البند"}</th><th style="text-align:end">${lang === "ar" ? "المبلغ" : "Amount (QAR)"}</th></tr></thead>
          <tbody>
            <tr><td>${lang === "ar" ? "الراتب الأساسي" : "Basic pay / الراتب الأساسي"}</td><td style="text-align:end" dir="ltr">${money(record.basic_pay)}</td></tr>
            <tr><td>${lang === "ar" ? "البدلات" : "Allowances / البدلات"}</td><td style="text-align:end" dir="ltr">${money(record.allowances)}</td></tr>
            <tr><td>${lang === "ar" ? "العمل الإضافي" : "Overtime / العمل الإضافي"}${record.overtime_note ? `<br><small>${esc(record.overtime_note)}</small>` : ""}</td><td style="text-align:end" dir="ltr">${money(record.overtime_pay)}</td></tr>
            <tr><td>${lang === "ar" ? "الخصومات" : "Deductions / الخصومات"}</td><td style="text-align:end" dir="ltr">-${money(record.deductions)}</td></tr>
            <tr><td>${lang === "ar" ? "خصم السلفة" : "Advances deducted / خصم السلفة"}</td><td style="text-align:end" dir="ltr">-${money(record.advances_deducted)}</td></tr>
          </tbody>
        </table>
        <div class="pr-totals">
          <div class="pr-kv pr-total"><strong>${lang === "ar" ? "صافي الراتب" : "NET PAY / صافي الراتب"}</strong><strong dir="ltr">${money(record.net_pay)}</strong></div>
        </div>
        ${record.notes ? `<p style="font-size:0.9em">${esc(record.notes)}</p>` : ""}
        <div class="pr-foot"><p>${esc(SHOP.nameEn)} · C.R. ${esc(SHOP.cr)}<br>${esc(SHOP.phone)}</p></div>
      </div>`;
  }

  function printPayslip(record, emp = {}, opts = {}) {
    triggerPrint(buildPayslipHtml(record, emp, opts), "@page { size: A4; margin: 14mm; }");
  }

  window.POS_PRINT = { money, formatDate, buildReceiptHtml, buildLabelsHtml, buildPayslipHtml, printReceipt, printLabels, printPayslip, SHOP };
})();
