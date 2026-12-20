"use client";
import { useState } from "react";
import { acceptPoints, membershipTerms, provider, trainerTerms, type ContractDetails, type ContractKind } from "@/lib/contract-terms";
import { currentLocale, localeTag, t } from "@/lib/i18n";

// The agreement filled in and accepted before paying (เพิ่มเติม 9): "สัญญาสมัครสมาชิก" for a membership and
// "สัญญาผู้ฝึกสอนส่วนบุคคล" for a personal trainer package. Used in the member app before the payment and at
// the counter before a sale; the back office prints it for both sides to sign. Every point the contract
// stresses must be ticked, and the full terms are one tap away.

export type ContractSubmit = { details: ContractDetails; accepted: true };

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

export function ContractForm({ kind, initial, itemName, amount, busy = false, error = "", submitLabel, onSubmit, onCancel }: {
  kind: ContractKind;
  initial?: Partial<ContractDetails> | null;
  itemName?: string;
  amount?: number;
  busy?: boolean;
  error?: string;
  submitLabel?: string;
  onSubmit: (value: ContractSubmit) => void;
  onCancel: () => void;
}) {
  const [details, setDetails] = useState<ContractDetails>({ fullName: "", phone: "", photoConsent: false, ...initial });
  const points = acceptPoints[kind];
  const [ticked, setTicked] = useState<boolean[]>(() => points.map(() => false));
  const [showTerms, setShowTerms] = useState(false);
  const [problem, setProblem] = useState("");
  const set = (patch: Partial<ContractDetails>) => setDetails((current) => ({ ...current, ...patch }));
  const membership = kind === "membership";
  const terms = membership ? membershipTerms : trainerTerms;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setProblem("");
    if (!ticked.every(Boolean)) return setProblem(t("กรุณาอ่านและติ๊กยอมรับเงื่อนไขให้ครบทุกข้อ"));
    onSubmit({ details: { ...details, fullName: details.fullName.trim(), phone: details.phone.trim() }, accepted: true });
  };
  return (
    <form className="contract-form" onSubmit={submit}>
      <header className="contract-head">
        <small>GYMNOS · {currentLocale() === "th" ? provider.name : provider.nameEn}</small>
        <h2>{membership ? t("สัญญาสมัครสมาชิก") : t("สัญญาผู้ฝึกสอนส่วนบุคคล")}</h2>
        {itemName ? <p>{t(itemName)}{amount ? ` · ${amount.toLocaleString(localeTag())} ฿` : ""}</p> : null}
        <p className="contract-lead">{t("กรอกข้อมูลและยอมรับเงื่อนไขก่อนชำระเงิน เจ้าหน้าที่จะพิมพ์สัญญาให้เซ็นที่เคาน์เตอร์")}</p>
      </header>
      <fieldset className="contract-fields">
        <legend>{t("ข้อมูลผู้รับบริการ")}</legend>
        <label>{t("ชื่อ-นามสกุล")}<input required minLength={2} maxLength={160} autoComplete="name" value={details.fullName} onChange={(event) => set({ fullName: event.target.value })} /></label>
        {membership ? <label>{t("เลขบัตรประชาชน / พาสปอร์ต")}<input required maxLength={20} value={details.idCard || ""} onChange={(event) => set({ idCard: event.target.value })} /></label> : <label>{t("ชื่อเล่น")}<input maxLength={60} value={details.nickname || ""} onChange={(event) => set({ nickname: event.target.value })} /></label>}
        {membership ? <label>{t("วันเกิด")}<input type="date" max={today()} value={details.birthDate || ""} onChange={(event) => set({ birthDate: event.target.value })} /></label> : null}
        <label>{t("เบอร์โทร")}<input required type="tel" inputMode="tel" minLength={9} maxLength={20} pattern="[+0-9 ()-]{9,20}" autoComplete="tel" value={details.phone} onChange={(event) => set({ phone: event.target.value })} /></label>
        {membership ? <label className="wide">{t("ที่อยู่")}<textarea required maxLength={400} rows={2} autoComplete="street-address" value={details.address || ""} onChange={(event) => set({ address: event.target.value })} /></label> : null}
        <label>{t("ผู้ติดต่อฉุกเฉิน")}<input maxLength={160} value={details.emergencyName || ""} onChange={(event) => set({ emergencyName: event.target.value })} /></label>
        <label>{t("เบอร์โทรฉุกเฉิน")}<input type="tel" inputMode="tel" maxLength={20} pattern="[+0-9 ()-]{0,20}" value={details.emergencyPhone || ""} onChange={(event) => set({ emergencyPhone: event.target.value })} /></label>
        {!membership ? <label>{t("เทรนเนอร์")}<input maxLength={160} value={details.trainerName || ""} onChange={(event) => set({ trainerName: event.target.value })} /></label> : null}
        {!membership ? <label>{t("จำนวนครั้ง")}<input maxLength={40} value={details.sessions || ""} placeholder={t("เช่น 10 ครั้ง")} onChange={(event) => set({ sessions: event.target.value })} /></label> : null}
        <label className="wide">{t("โรคประจำตัว อาการบาดเจ็บ หรือการตั้งครรภ์ (ถ้ามี)")}<textarea maxLength={500} rows={2} value={details.health || ""} onChange={(event) => set({ health: event.target.value })} /></label>
        {membership ? (
          <fieldset className="wide contract-consent">
            <legend>{t("ยินยอมให้ใช้ภาพ/วิดีโอเพื่อการประชาสัมพันธ์ (PDPA)")}</legend>
            <label><input type="radio" name="photo-consent" checked={details.photoConsent === true} onChange={() => set({ photoConsent: true })} /> {t("ยินยอม")}</label>
            <label><input type="radio" name="photo-consent" checked={details.photoConsent !== true} onChange={() => set({ photoConsent: false })} /> {t("ไม่ยินยอม")}</label>
          </fieldset>
        ) : null}
      </fieldset>
      <fieldset className="contract-accept">
        <legend>{t("เงื่อนไขสำคัญ (ติ๊กยอมรับทุกข้อ)")}</legend>
        {points.map((point, index) => (
          <label key={point}><input type="checkbox" checked={ticked[index]} onChange={(event) => {
            const next = ticked.map((value, at) => (at === index ? event.target.checked : value));
            setTicked(next);
            if (next.every(Boolean)) setProblem("");
          }} /> {t(point)}</label>
        ))}
        <button type="button" className="contract-terms-toggle" aria-expanded={showTerms} onClick={() => setShowTerms((value) => !value)}>{showTerms ? t("ซ่อนสัญญาฉบับเต็ม") : t("อ่านสัญญาฉบับเต็ม")}</button>
        {showTerms ? (
          <div className="contract-terms">
            {terms.map((section) => (
              <section key={section.no}>
                <h3>{section.no}. {section.title}</h3>
                {section.items.map((item) => <p key={item.no}><b>{item.no}{item.title ? ` ${item.title}:` : ""}</b> {item.text}</p>)}
              </section>
            ))}
          </div>
        ) : null}
      </fieldset>
      {problem || error ? <p role="alert" className="contract-error">{problem || error}</p> : null}
      <div className="contract-actions">
        <button type="button" className="ghost" disabled={busy} onClick={onCancel}>{t("กลับ")}</button>
        <button type="submit" className="primary" disabled={busy}>{busy ? t("กำลังดำเนินการ…") : submitLabel || t("ยอมรับและไปชำระเงิน")}</button>
      </div>
    </form>
  );
}
