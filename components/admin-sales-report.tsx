"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { AdminNotice } from "@/components/admin-notice";
import type { SalesReport } from "@/lib/report-sales";

// รายงาน 8 "เพิ่ม column": the sales of a period by channel (online in the app / walk-in at the counter),
// by kind (courts, classes, memberships, passes, coupons, personal training, equipment and shop items),
// by staff member (sales, court staff, part-time) and by trainer with their commission (freelance), what
// each promotion gave away (to customers, to staff and each kind of staff discount), and the points and
// Coins earned and used. The overview shows the month so far in short.

type Lang = "th" | "en";

const copy = {
  th: {
    from: "ตั้งแต่", to: "ถึง", reload: "แสดง", export: "ส่งออก CSV", loading: "กำลังคำนวณ…", failed: "โหลดรายงานไม่สำเร็จ", capped: "ช่วงนี้มีรายการมากเกิน 20,000 รายการ ตัวเลขอาจไม่ครบ เลือกช่วงให้สั้นลง",
    total: "ยอดขายรวม", count: "รายการ", app: "ขายออนไลน์ (แอป)", counter: "Walk-in (เคาน์เตอร์)", topups: "เติม Wallet (ไม่นับเป็นยอดขาย)",
    daily: "ยอดขายรายวันแยกประเภท", day: "วันที่", sum: "รวม",
    sellers: "ยอดขายตามพนักงาน (เซลล์ · staff สนาม · part-time)", sellersEmpty: "ยังไม่มียอดขายที่บันทึกโดยพนักงานในช่วงนี้", name: "ชื่อ", type: "ประเภท", sales: "ยอดขาย", commission: "ค่าคอม",
    trainers: "เทรนเนอร์ส่วนตัว (ฟรีแลนซ์ ดูค่าคอม)", trainersEmpty: "ยังไม่มียอดขายเทรนเนอร์ในช่วงนี้",
    promotions: "โปรโมชันและส่วนลดที่ให้ไป", promoKind: "รูปแบบ", given: "ส่วนลดที่ให้", pricing: { promotion: "ราคาโปรโมชัน (ลูกค้า)", deal: "ดีลประจำสัปดาห์ (ลูกค้า)", staff: "ส่วนลดพนักงาน (รวม)", member: "ราคา Member (สมาชิก PPA)" } as Record<string, string>,
    staffKinds: "ส่วนลดพนักงานแยกประเภท", promoEmpty: "ยังไม่มีการขายด้วยโปรโมชันในช่วงนี้", weeklyCoupons: "คูปองฟรีที่แจกจากดีล", trainerBonus: "ชั่วโมงเทรนฟรีที่ให้", value: "มูลค่า",
    points: "ระบบแต้มและ Coin", pointsEarned: "แต้มที่ได้", pointsUsed: "แต้มที่ใช้", coinsEarned: "Coin ที่ได้", coinsUsed: "Coin ที่ใช้",
    month: "เดือนนี้ถึงวันนี้", channels: "แยกช่องทาง", kinds: "แยกประเภท", openFull: "ดูรายงานยอดขายเต็ม",
  },
  en: {
    from: "From", to: "To", reload: "Show", export: "Export CSV", loading: "Calculating…", failed: "Could not load the report", capped: "More than 20,000 sales in this period: figures may be incomplete. Choose a shorter period.",
    total: "Total sales", count: "sales", app: "Online (app)", counter: "Walk-in (counter)", topups: "Wallet top-ups (not sales)",
    daily: "Daily sales by kind", day: "Date", sum: "Total",
    sellers: "Sales by staff member (sales · court staff · part-time)", sellersEmpty: "No sales recorded by staff in this period", name: "Name", type: "Kind", sales: "Sales", commission: "Commission",
    trainers: "Personal trainers (freelance commission)", trainersEmpty: "No personal training sales in this period",
    promotions: "Promotions and discounts given", promoKind: "Kind", given: "Discount given", pricing: { promotion: "Promotion price (customers)", deal: "Weekly deal (customers)", staff: "Staff discount (all)", member: "Member price (PPA members)" } as Record<string, string>,
    staffKinds: "Staff discount by kind", promoEmpty: "No promotional sales in this period", weeklyCoupons: "Free coupons from deals", trainerBonus: "Free training hours given", value: "Value",
    points: "Points and Coins", pointsEarned: "Points earned", pointsUsed: "Points used", coinsEarned: "Coins earned", coinsUsed: "Coins used",
    month: "This month to date", channels: "By channel", kinds: "By kind", openFull: "Open the full sales report",
  },
};

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

function csv(rows: Record<string, unknown>[]) {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    const safe = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((header) => cell(row[header])).join(","))].join("\n");
}

export function AdminSalesReport({ lang, compact = false, onOpenFull }: { lang: Lang; compact?: boolean; onOpenFull?: () => void }) {
  const t = copy[lang];
  const locale = lang === "th" ? "th-TH" : "en-GB";
  const [from, setFrom] = useState(() => `${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [asked, setAsked] = useState({ from, to });
  const [data, setData] = useState<SalesReport | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/reports/sales?${new URLSearchParams(asked)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!alive) return;
        if (!response.ok) return setError(body.message || t.failed);
        setError("");
        setData(body);
      })
      .catch(() => alive && setError(t.failed));
    return () => { alive = false; };
  }, [asked, t.failed]);
  const baht = (value: number) => `${Math.round(Number(value || 0)).toLocaleString(locale)} ฿`;
  const categories = useMemo(() => (data ? data.category.map((row) => row.key) : []), [data]);
  const dayRows = useMemo(() => (data ? data.days.map((day) => ({ [t.day]: day.day, [t.sum]: day.total, [t.app]: day.app, [t.counter]: day.counter, ...Object.fromEntries(categories.map((key) => [data.labels.categories[lang][key as keyof typeof data.labels.categories.th] || key, day.values[key] || 0])) })) : []), [data, categories, lang, t.day, t.sum, t.app, t.counter]);
  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([`﻿${csv(dayRows)}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `ppa-sales-${data.from}-${data.to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (error) return <AdminNotice tone="error" lang={lang}>{error}</AdminNotice>;
  if (!data) return <p className="admin-state" role="status">{t.loading}</p>;
  const channel = (key: string) => data.channel.find((row) => row.key === key) || { total: 0, count: 0 };
  const share = (value: number) => (data.total ? Math.round((value / data.total) * 100) : 0);

  const summary = (
    <div className="admin-sales-summary">
      <div className="report-card"><span>{t.total}</span><b>{baht(data.total)}</b><small>{data.count.toLocaleString(locale)} {t.count} · {compact ? t.month : `${data.from} – ${data.to}`}</small></div>
      <div className="report-card channel-app"><span>{t.app}</span><b>{baht(channel("app").total)}</b><small>{share(channel("app").total)}% · {channel("app").count} {t.count}</small></div>
      <div className="report-card channel-counter"><span>{t.counter}</span><b>{baht(channel("counter").total)}</b><small>{share(channel("counter").total)}% · {channel("counter").count} {t.count}</small></div>
      <div className="report-card"><span>{t.topups}</span><b>{baht(data.topups)}</b><small>{compact ? t.month : `${data.from} – ${data.to}`}</small></div>
    </div>
  );
  const kinds = (
    <ul className="admin-sales-kinds">
      {data.category.filter((row) => row.total > 0).map((row) => <li key={row.key}><span>{data.labels.categories[lang][row.key as keyof typeof data.labels.categories.th] || row.key}</span><span className="admin-sales-bar" aria-hidden="true"><i style={{ width: `${Math.max(share(row.total), 1)}%` }} /></span><b>{baht(row.total)}</b><small>{row.count} {t.count}</small></li>)}
    </ul>
  );
  if (compact) {
    return (
      <section className="admin-panel" data-tone="reports">
        <h2>{t.month} · {t.channels} / {t.kinds}</h2>
        {summary}
        {kinds}
        {onOpenFull ? <button type="button" className="admin-button" onClick={onOpenFull}>{t.openFull}</button> : null}
      </section>
    );
  }
  return (
    <div className="admin-report-content admin-sales-report">
      <section className="admin-panel" data-tone="reports">
        <div className="admin-filterbar">
          <label>{t.from}<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>{t.to}<input type="date" value={to} min={from} max={today()} onChange={(event) => setTo(event.target.value)} /></label>
          <button type="button" onClick={() => { setData(null); setAsked({ from, to }); }}>{t.reload}</button>
          <button type="button" className="admin-export" onClick={download}><Download aria-hidden="true" />{t.export}</button>
        </div>
        {data.capped ? <AdminNotice tone="warning" lang={lang}>{t.capped}</AdminNotice> : null}
        {summary}
        {kinds}
      </section>
      <section className="admin-panel">
        <h2>{t.daily}</h2>
        <div className="admin-table-scroll">
          <table className="admin-sales-table">
            <thead><tr><th scope="col">{t.day}</th><th scope="col" className="num">{t.sum}</th><th scope="col" className="num">{t.app}</th><th scope="col" className="num">{t.counter}</th>{categories.map((key) => <th scope="col" className="num" key={key}>{data.labels.categories[lang][key as keyof typeof data.labels.categories.th] || key}</th>)}</tr></thead>
            <tbody>{[...data.days].reverse().map((day) => <tr key={day.day}><td>{new Date(`${day.day}T12:00:00+07:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" })}</td><td className="num"><b>{baht(day.total)}</b></td><td className="num">{baht(day.app)}</td><td className="num">{baht(day.counter)}</td>{categories.map((key) => <td className="num" key={key}>{day.values[key] ? baht(day.values[key]) : "-"}</td>)}</tr>)}</tbody>
            <tfoot><tr><th scope="row">{t.sum}</th><td className="num"><b>{baht(data.total)}</b></td><td className="num">{baht(channel("app").total)}</td><td className="num">{baht(channel("counter").total)}</td>{data.category.map((row) => <td className="num" key={row.key}>{baht(row.total)}</td>)}</tr></tfoot>
          </table>
        </div>
      </section>
      <div className="admin-report-grid">
        <section className="admin-panel">
          <h2>{t.sellers}</h2>
          {data.sellers.length ? (
            <div className="admin-table-scroll"><table><thead><tr><th scope="col">{t.name}</th><th scope="col">{t.type}</th><th scope="col" className="num">{t.count}</th><th scope="col" className="num">{t.sales}</th><th scope="col" className="num">{t.commission}</th></tr></thead>
              <tbody>{data.sellers.map((row) => <tr key={row.id}><td>{row.name}</td><td>{data.labels.staffTypes[lang][row.staffType as keyof typeof data.labels.staffTypes.th] || row.staffType}</td><td className="num">{row.count}</td><td className="num">{baht(row.total)}</td><td className="num">{row.commissionRate ? `${baht(row.commission)} (${row.commissionRate}%)` : "-"}</td></tr>)}</tbody></table></div>
          ) : <p className="admin-state">{t.sellersEmpty}</p>}
        </section>
        <section className="admin-panel">
          <h2>{t.trainers}</h2>
          {data.trainers.length ? (
            <div className="admin-table-scroll"><table><thead><tr><th scope="col">{t.name}</th><th scope="col">{t.type}</th><th scope="col" className="num">{t.count}</th><th scope="col" className="num">{t.sales}</th><th scope="col" className="num">{t.commission}</th></tr></thead>
              <tbody>{data.trainers.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.workType === "freelance" ? (lang === "th" ? "ฟรีแลนซ์" : "Freelance") : (lang === "th" ? "ประจำ" : "Staff")}</td><td className="num">{row.count}</td><td className="num">{baht(row.total)}</td><td className="num">{row.commissionRate ? `${baht(row.commission)} (${row.commissionRate}%)` : "-"}</td></tr>)}</tbody></table></div>
          ) : <p className="admin-state">{t.trainersEmpty}</p>}
        </section>
        <section className="admin-panel">
          <h2>{t.promotions}</h2>
          {data.promotions.length ? (
            <div className="admin-table-scroll"><table><thead><tr><th scope="col">{t.promoKind}</th><th scope="col" className="num">{t.count}</th><th scope="col" className="num">{t.sales}</th><th scope="col" className="num">{t.given}</th></tr></thead>
              <tbody>{data.promotions.map((row) => <tr key={row.key}><td>{t.pricing[row.key] || row.key}</td><td className="num">{row.count}</td><td className="num">{baht(row.total)}</td><td className="num">{baht(row.given)}</td></tr>)}</tbody></table></div>
          ) : <p className="admin-state">{t.promoEmpty}</p>}
          {data.staffDiscounts.length ? (
            <>
              <h3 className="admin-subhead">{t.staffKinds}</h3>
              <div className="admin-table-scroll"><table><thead><tr><th scope="col">{t.type}</th><th scope="col" className="num">{t.count}</th><th scope="col" className="num">{t.sales}</th><th scope="col" className="num">{t.given}</th></tr></thead>
                <tbody>{data.staffDiscounts.map((row) => <tr key={row.key}><td>{data.labels.staffCategories[lang][row.key as keyof typeof data.labels.staffCategories.th] || row.key}</td><td className="num">{row.count}</td><td className="num">{baht(row.total)}</td><td className="num">{baht(row.given)}</td></tr>)}</tbody></table></div>
            </>
          ) : null}
          <dl className="admin-sales-giveaways"><div><dt>{t.weeklyCoupons}</dt><dd>{data.giveaways.weeklyCoupons.toLocaleString(locale)}</dd></div><div><dt>{t.trainerBonus}</dt><dd>{data.giveaways.trainerBonusHours.toLocaleString(locale)} · {t.value} {baht(data.giveaways.trainerBonusValue)}</dd></div></dl>
        </section>
        <section className="admin-panel">
          <h2>{t.points}</h2>
          <dl className="admin-sales-giveaways"><div><dt>{t.pointsEarned}</dt><dd>{data.points.pointsEarned.toLocaleString(locale)}</dd></div><div><dt>{t.pointsUsed}</dt><dd>{data.points.pointsUsed.toLocaleString(locale)}</dd></div><div><dt>{t.coinsEarned}</dt><dd>{data.points.coinsEarned.toLocaleString(locale)}</dd></div><div><dt>{t.coinsUsed}</dt><dd>{data.points.coinsUsed.toLocaleString(locale)}</dd></div></dl>
        </section>
      </div>
    </div>
  );
}
