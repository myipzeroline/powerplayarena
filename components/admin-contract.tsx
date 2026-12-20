"use client";

import { useEffect, useState } from "react";
import { Printer, X } from "lucide-react";
import { contractNo, membershipTerms, provider, trainerTerms, type ContractDetails, type TermsSection } from "@/lib/contract-terms";

// The printed agreement (เพิ่มเติม 9), laid out like the company's paper drafts: the provider, the member's
// details as they filled them in, the terms, and signature boxes for both sides. Printed twice, one copy
// each (ข้อ 5.3).

type Data = {
  contract: { id: number; kind: "membership" | "trainer"; itemName: string | null; amount: number | null; details: ContractDetails; termsVersion: string; acceptedAt: string; contractNo: string };
  member: { displayName: string; memberCode: string };
  payment: { paymentNo: string; method: string; paidAt: string | null; status: string } | null;
  staffName: string | null;
};

const methods: Record<string, string> = { cash: "เงินสด", promptpay: "โอนเงิน", card: "บัตรเครดิต", wallet: "เครดิตในแอป", line_pay: "LINE Pay" };
const thaiDate = (value: string | null | undefined) => (value ? new Date(value.length === 10 ? `${value}T00:00:00+07:00` : value).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }) : "");
const line = (value: unknown) => (value === undefined || value === null || value === "" ? " " : String(value));

function Terms({ sections }: { sections: TermsSection[] }) {
  const strong = (text: string, words: string[] = []) => {
    if (!words.length) return text;
    const parts = text.split(new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|")})`));
    return parts.map((part, index) => (words.includes(part) ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>));
  };
  return (
    <>
      {sections.map((section) => (
        <section key={section.no} className="contract-section">
          <h2><span>{section.no}</span>{section.title}</h2>
          {section.items.map((item) => <p key={item.no}><b>{item.no}</b> {item.title ? <b>{item.title}: </b> : null}{strong(item.text, item.strong)}</p>)}
        </section>
      ))}
    </>
  );
}

export function AdminContract({ id }: { id: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/admin/contracts?id=${id}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || "โหลดสัญญาไม่สำเร็จ");
        setData(body);
      })
      .catch((reason: Error) => setError(reason.message));
  }, [id]);
  if (error) return <p className="receipt-state" role="alert">{error}</p>;
  if (!data) return <p className="receipt-state" role="status">กำลังโหลดสัญญา…</p>;
  const { contract, payment } = data;
  const d = contract.details;
  const membership = contract.kind === "membership";
  const months = d.months || (/(\d+)\s*เดือน/.exec(contract.itemName || "")?.[1] ? Number(/(\d+)\s*เดือน/.exec(contract.itemName || "")?.[1]) : undefined);
  return (
    <article className="contract-sheet">
      <div className="receipt-actions">
        <button type="button" onClick={() => window.print()}><Printer aria-hidden="true" />พิมพ์สัญญา (2 ฉบับ)</button>
        <button type="button" onClick={() => window.close()}><X aria-hidden="true" />ปิด</button>
      </div>
      <header className="contract-banner">
        <div className="contract-brand"><b>GYMNOS</b><small>{provider.name}</small></div>
        <div><h1>{membership ? "สัญญาสมัครสมาชิก" : "สัญญาผู้ฝึกสอนส่วนบุคคล"}</h1><p>{membership ? "MEMBERSHIP AGREEMENT" : "PERSONAL TRAINER AGREEMENT"}</p></div>
        <dl><dt>เลขที่สัญญา</dt><dd>{contract.contractNo || contractNo(contract.id)}</dd>{!membership && d.memberContractNo ? <><dt>เลขที่สัญญาสมาชิก</dt><dd>{d.memberContractNo}</dd></> : null}<dt>วันที่ทำสัญญา</dt><dd>{thaiDate(contract.acceptedAt)}</dd></dl>
      </header>
      <div className="contract-parties">
        <section><h2>ผู้ให้บริการ · PROVIDER</h2><dl><dt>ชื่อ</dt><dd>{provider.name} ({provider.nameEn}) — {provider.brand}</dd>{membership ? <><dt>ที่ตั้ง</dt><dd>{provider.address}</dd><dt>เลขผู้เสียภาษี</dt><dd>{provider.taxId}</dd><dt>โทร</dt><dd>{provider.phone}</dd><dt>อีเมล</dt><dd>{provider.email}</dd></> : <><dt>สถานประกอบการ</dt><dd>{provider.brand}</dd></>}</dl></section>
        <section><h2>ผู้รับบริการ · {membership ? "MEMBER" : "CLIENT"}</h2><dl>
          <dt>ชื่อ-สกุล</dt><dd>{line(d.fullName)}</dd>
          {membership ? <><dt>เลขบัตร ปชช./พาสปอร์ต</dt><dd>{line(d.idCard)}</dd><dt>วันเกิด</dt><dd>{line(thaiDate(d.birthDate))}</dd></> : <><dt>ชื่อเล่น</dt><dd>{line(d.nickname)}</dd></>}
          <dt>โทร</dt><dd>{line(d.phone)}</dd>
          {membership ? <><dt>ที่อยู่</dt><dd>{line(d.address)}</dd></> : null}
          <dt>ผู้ติดต่อฉุกเฉิน</dt><dd>{line(d.emergencyName)}</dd><dt>โทรฉุกเฉิน</dt><dd>{line(d.emergencyPhone)}</dd>
          <dt>รหัสสมาชิกแอป</dt><dd>{data.member.memberCode}</dd>
        </dl></section>
      </div>
      <section className="contract-section">
        <h2><span>1</span>{membership ? "ประเภทสมาชิกและระยะเวลาสัญญา" : "แพ็กเกจและระยะเวลาฝึก"}</h2>
        {membership ? (
          <>
            <p className="contract-choices">{[1, 6, 12].map((value) => <span key={value}>{months === value ? "☑" : "☐"} {value === 1 ? "รายเดือน (1 เดือน)" : value === 6 ? "ราย 6 เดือน" : "รายปี (12 เดือน)"}</span>)}</p>
            <p><b>1.2 รายละเอียดแพ็กเกจและโซนที่สมัคร:</b> {line(contract.itemName || d.packageText)}</p>
            <p><b>1.3 ระยะเวลาสัญญา:</b> เริ่มวันที่ {line(thaiDate(d.startDate || payment?.paidAt || contract.acceptedAt))} ถึงวันที่ {line(thaiDate(d.endDate))}</p>
          </>
        ) : (
          <>
            <p><b>1.1 ประเภท:</b> {line(d.sessions || contract.itemName)} · เทรนเนอร์ {line(d.trainerName)}</p>
            <p><b>1.2 ระยะเวลาฝึก:</b> เริ่มวันที่ {line(thaiDate(d.startDate))} ถึงวันที่ {line(thaiDate(d.endDate))} (ต้องใช้ภายในอายุสมาชิก GYMNOS เว้นแต่ตกลงเป็นอย่างอื่น)</p>
          </>
        )}
      </section>
      <section className="contract-section">
        <h2><span>2</span>ค่าบริการ ช่องทางการชำระเงิน{membership ? " และการไม่คืนเงิน" : ""}</h2>
        <p><b>{membership ? "2.2 ค่าสมาชิกสุทธิ รวมทั้งสิ้น" : "2.1 ค่าบริการสุทธิ"}</b> {contract.amount !== null ? `${contract.amount.toLocaleString("th-TH")} บาท` : "............ บาท"} · ชำระเต็มยอดผ่าน {payment ? methods[payment.method] || payment.method : "............"}{payment ? ` · อ้างอิง ${payment.paymentNo}` : ""}</p>
      </section>
      <Terms sections={membership ? membershipTerms : trainerTerms} />
      <section className="contract-section">
        <h2>ข้อมูลสุขภาพ (ถ้ามี)</h2>
        <p className="contract-box">{line(d.health)}</p>
        {membership ? <p><b>การใช้ภาพ/วิดีโอเพื่อการประชาสัมพันธ์ (5.2):</b> {d.photoConsent ? "☑ ยินยอม ☐ ไม่ยินยอม" : "☐ ยินยอม ☑ ไม่ยินยอม"}</p> : null}
        <p className="contract-accepted">ผู้รับบริการกรอกข้อมูลและยอมรับเงื่อนไขทั้งหมดในระบบเมื่อ {new Date(contract.acceptedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })} (ฉบับเงื่อนไข {contract.termsVersion}){data.staffName ? ` · เจ้าหน้าที่ ${data.staffName}` : " · ผ่านแอป"}</p>
      </section>
      <div className={`contract-signatures ${membership ? "two" : "three"}`}>
        <section><h2>ผู้รับบริการ · {membership ? "MEMBER" : "CLIENT"}</h2><p>ลงชื่อ ........................................</p><p>( {line(d.fullName)} )</p><p>วันที่ ........ / ........ / ............</p></section>
        {!membership ? <section><h2>ผู้ฝึกสอนส่วนบุคคล · TRAINER</h2><p>ลงชื่อ ........................................</p><p>( {line(d.trainerName)} )</p><p>วันที่ ........ / ........ / ............</p></section> : null}
        <section><h2>ผู้ให้บริการ · {membership ? "PROVIDER" : "COMPANY"}</h2><p>ลงชื่อ ........................................ ผู้มีอำนาจลงนาม</p><p>( ........................................ )</p><p>{provider.name}</p></section>
      </div>
      <footer className="contract-footer">สัญญานี้จัดทำเป็น 2 ฉบับ ผู้ให้บริการและผู้รับบริการเก็บไว้ฝ่ายละ 1 ฉบับ · {provider.brand} · {provider.name}</footer>
    </article>
  );
}
