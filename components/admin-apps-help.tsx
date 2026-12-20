"use client";

import { useSyncExternalStore } from "react";
import { ExternalLink, MessageCircle, MonitorSmartphone, Smartphone } from "lucide-react";
import { AdminDialog } from "@/components/admin-dialog";

// เพิ่มเติม 9: "หาวิธีเป็นแอปหน้าจอใน iOS" and "หาวิธีเปิด LINE OA ผ่านคอม". One page in the account menu
// that tells staff how to put the back office on a phone, tablet or computer as an app
// (public/admin.webmanifest, app/AdminConsole/layout.tsx), how members put the PPA icon on an iPhone
// (the member app lives in LINE: the icon opens the page whose "เปิดใน LINE" button hands over to LINE),
// and how to answer the LINE Official Account chat from a computer (LINE Official Account Manager).

type Lang = "th" | "en";
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// Chrome and Edge offer installing once the page has loaded: keep that offer for the button below.
let installOffer: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => { installOffer = event as InstallPrompt; changed(); });
  window.addEventListener("appinstalled", () => { installOffer = null; changed(); });
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", listener);
  return () => { listeners.delete(listener); media.removeEventListener("change", listener); };
};
const standaloneNow = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const LINE_OA_CHAT = "https://chat.line.biz/";
const LINE_OA_MANAGER = "https://manager.line.biz/";

const copy = {
  th: {
    small: "วิธีใช้งาน", title: "แอปบนหน้าจอ และ LINE OA บนคอมพิวเตอร์", close: "ปิด",
    adminTitle: "ติดตั้งหลังบ้านเป็นแอป", installed: "เครื่องนี้เปิดหลังบ้านแบบแอปอยู่แล้ว",
    iosTitle: "iPhone / iPad (Safari)",
    iosSteps: ["เปิดหน้าหลังบ้านนี้ใน Safari", "แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น)", "เลือก “เพิ่มไปยังหน้าจอโฮม” แล้วแตะ “เพิ่ม”", "เปิดไอคอน “PPA หลังบ้าน” และเข้าสู่ระบบครั้งแรกในแอป"],
    otherTitle: "Android และคอมพิวเตอร์ (Chrome / Edge)",
    otherSteps: ["มือถือ: เมนู ⋮ ของเบราว์เซอร์ → “ติดตั้งแอป” หรือ “เพิ่มไปยังหน้าจอหลัก”", "คอมพิวเตอร์: กดไอคอนติดตั้งท้ายช่องที่อยู่ หลังบ้านจะเปิดเป็นหน้าต่างแยกของตัวเอง"],
    installNow: "ติดตั้งบนเครื่องนี้",
    adminNote: "แอปหลังบ้านใช้ข้อมูลจริงจากเซิร์ฟเวอร์ ต้องต่ออินเทอร์เน็ต และออกจากระบบเองเมื่อครบ 8 ชั่วโมงเหมือนบนเบราว์เซอร์",
    memberTitle: "ไอคอนแอปสมาชิกบน iPhone",
    memberText: "แอปสมาชิกทำงานใน LINE (ยืนยันตัวตนด้วยบัญชี LINE) จึงไม่มีแอปแยกใน App Store บอกสมาชิกให้เพิ่มไอคอน PPA ไว้บนหน้าจอดังนี้",
    memberSteps: (url: string) => [`เปิด ${url} ใน Safari`, "แตะปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”", "แตะไอคอน PPA แล้วกด “เปิดใน LINE” ระบบจะพาเข้าแอปสมาชิกใน LINE"],
    memberNote: "ทางลัดที่เข้าแอปใน LINE ได้ในแตะเดียว (liff.createShortcutOnHomeScreen) ใช้ได้เฉพาะ LINE MINI App ที่ผ่านการรับรองจาก LINE แล้ว",
    oaTitle: "LINE OA ผ่านคอมพิวเตอร์",
    oaText: "ตอบแชตลูกค้าในนาม PPA จากคอมพิวเตอร์ด้วย LINE Official Account Manager บนเบราว์เซอร์ (Chrome, Edge หรือ Safari) ไม่ต้องลงโปรแกรม",
    oaSteps: [
      "เปิด chat.line.biz แล้วเข้าสู่ระบบด้วยบัญชี LINE หรือ LINE Business ID ที่มีสิทธิ์ในบัญชี LINE OA ของ PPA",
      "พนักงานใหม่: ผู้ดูแลบัญชีเปิด manager.line.biz → ตั้งค่า → จัดการสิทธิ์ → เพิ่มสมาชิก เลือกสิทธิ์สำหรับตอบแชต (เช่น Operator (chat only)) แล้วส่งลิงก์เชิญให้พนักงาน",
      "ถ้ายังตอบแชตไม่ได้: ตั้งค่าการตอบกลับ แล้วเปิดโหมด “แชต”",
      "อนุญาตการแจ้งเตือนของเบราว์เซอร์ เพื่อรู้ทันทีเมื่อมีข้อความใหม่",
    ],
    openChat: "เปิดแชต LINE OA", openManager: "เปิด LINE OA Manager",
    oaNote: "LINE บนคอมพิวเตอร์ (LINE สำหรับ PC/Mac) คุยกับ PPA ได้ในฐานะลูกค้าเท่านั้น การตอบในนาม PPA ใช้ LINE OA Manager · ชื่อเมนูอาจต่างเล็กน้อยตามเวอร์ชันของ LINE",
  },
  en: {
    small: "How to", title: "Home-screen apps and LINE OA on a computer", close: "Close",
    adminTitle: "Install the back office as an app", installed: "This device already opens the back office as an app",
    iosTitle: "iPhone / iPad (Safari)",
    iosSteps: ["Open this back office in Safari", "Tap Share (the square with an arrow up)", "Choose “Add to Home Screen”, then tap “Add”", "Open the “PPA หลังบ้าน” icon and sign in once inside the app"],
    otherTitle: "Android and computers (Chrome / Edge)",
    otherSteps: ["Phone: the browser menu ⋮ → “Install app” or “Add to Home screen”", "Computer: click the install icon at the end of the address bar; the back office opens in its own window"],
    installNow: "Install on this device",
    adminNote: "The app always shows live data from the server, needs the internet, and signs out after 8 hours, like the browser.",
    memberTitle: "The member app icon on an iPhone",
    memberText: "The member app runs inside LINE (members sign in with their LINE account), so there is no separate App Store app. Members put the PPA icon on their home screen like this:",
    memberSteps: (url: string) => [`Open ${url} in Safari`, "Tap Share, then “Add to Home Screen”", "Tap the PPA icon, then “Open in LINE”: it opens the member app in LINE"],
    memberNote: "A one-tap shortcut straight into LINE (liff.createShortcutOnHomeScreen) is only available to LINE MINI Apps verified by LINE.",
    oaTitle: "LINE OA on a computer",
    oaText: "Answer customers' chats as PPA from a computer with LINE Official Account Manager in a browser (Chrome, Edge or Safari); nothing to install.",
    oaSteps: [
      "Open chat.line.biz and sign in with a LINE account or LINE Business ID that has access to PPA's LINE Official Account",
      "New staff: an account admin opens manager.line.biz → Settings → Permissions → Add member, picks a chat role (e.g. Operator (chat only)) and sends the invitation link",
      "If chats cannot be answered: Response settings → turn on Chat",
      "Allow the browser's notifications to hear about new messages right away",
    ],
    openChat: "Open LINE OA chat", openManager: "Open LINE OA Manager",
    oaNote: "LINE for PC/Mac only chats with PPA as a customer; answering as PPA uses LINE OA Manager. Menu names may differ slightly between LINE versions.",
  },
};

export function AdminAppsHelp({ lang, onClose }: { lang: Lang; onClose: () => void }) {
  const t = copy[lang];
  const standalone = useSyncExternalStore(subscribe, standaloneNow, () => false);
  const offer = useSyncExternalStore(subscribe, () => installOffer, () => null);
  const memberUrl = typeof window === "undefined" ? "" : window.location.origin.replace(/^https?:\/\//, "");
  const install = async () => {
    const event = installOffer;
    if (!event) return;
    await event.prompt();
    await event.userChoice.catch(() => null);
    installOffer = null;
    changed();
  };
  return (
    <AdminDialog onClose={onClose}>
      <section className="admin-modal admin-apps-help">
        <header>
          <div><small>{t.small}</small><h2>{t.title}</h2></div>
          <button type="button" aria-label={t.close} onClick={onClose}>×</button>
        </header>
        <div className="admin-apps-body">
          <section>
            <h3><MonitorSmartphone aria-hidden="true" /> {t.adminTitle}</h3>
            {standalone ? <p className="admin-apps-installed">✓ {t.installed}</p> : null}
            <div className="admin-apps-columns">
              <div>
                <h4>{t.iosTitle}</h4>
                <ol>{t.iosSteps.map((step) => <li key={step}>{step}</li>)}</ol>
              </div>
              <div>
                <h4>{t.otherTitle}</h4>
                <ol>{t.otherSteps.map((step) => <li key={step}>{step}</li>)}</ol>
                {offer && !standalone ? <button type="button" className="admin-button" onClick={() => void install()}>{t.installNow}</button> : null}
              </div>
            </div>
            <p className="admin-apps-note">{t.adminNote}</p>
          </section>
          <section>
            <h3><Smartphone aria-hidden="true" /> {t.memberTitle}</h3>
            <p>{t.memberText}</p>
            <ol>{t.memberSteps(memberUrl).map((step) => <li key={step}>{step}</li>)}</ol>
            <p className="admin-apps-note">{t.memberNote}</p>
          </section>
          <section>
            <h3><MessageCircle aria-hidden="true" /> {t.oaTitle}</h3>
            <p>{t.oaText}</p>
            <ol>{t.oaSteps.map((step) => <li key={step}>{step}</li>)}</ol>
            <div className="admin-apps-links">
              <a className="admin-button" href={LINE_OA_CHAT} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t.openChat}</a>
              <a className="admin-button" href={LINE_OA_MANAGER} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />{t.openManager}</a>
            </div>
            <p className="admin-apps-note">{t.oaNote}</p>
          </section>
        </div>
      </section>
    </AdminDialog>
  );
}
