"use client";
import { useState } from "react";
export function MeetingGate({
  reportId,
  companyName,
  booking,
  preview,
}: {
  reportId: string;
  companyName: string;
  booking?: string;
  preview?: boolean;
}) {
  const [type, choose] = useState("Strategy session"),
    [phone, prefer] = useState(false),
    [pending, wait] = useState(false),
    [done, finish] = useState(false),
    [error, alertUser] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (preview || pending) return;
    const form = Object.fromEntries(new FormData(e.currentTarget));
    wait(true);
    alertUser("");
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, requestType: type, consent: form.consent === "on", reportId }),
      });
      if (!res.ok) throw Error((await res.json()).error);
      finish(true);
    } catch (e) {
      alertUser(e instanceof Error ? e.message : "Unable to save your request.");
    } finally {
      wait(false);
    }
  }
  return (
    <section id="meeting-gate" className="sales sheet scroll-mt-24 rounded-2xl bg-white p-6 sm:p-8">
      <div>
        <div className="kicker">Next steps with Marvoz</div>
        <h2>Let’s discuss growth opportunities for {companyName}</h2>
        <p>
          Review the biggest gaps with our team or request a tailored roadmap. Your report remains available either
          way.
        </p>
      </div>
      {done ? (
        <div role="status">
          <strong>Your request has been saved.</strong>
          <p>
            Marvoz can follow up using your preferred contact method.{" "}
            {type === "Strategy session" && "Your appointment is not yet confirmed."}
          </p>
          {booking && type === "Strategy session" && (
            <a className="gtm-btn primary mt-3" href={booking} target="_blank" rel="noreferrer">
              Choose a meeting time ↗
            </a>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="no-print space-y-4">
          <div className="row">
            {["Strategy session", "Growth roadmap"].map((t) => (
              <button
                type="button"
                key={t}
                className="gtm-btn"
                aria-pressed={type === t}
                onClick={() => choose(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="fields">
            {[
              ["name", "Full name"],
              ["email", "Work email"],
              ["visitorCompany", "Your company"],
              ["role", "Job title"],
            ].map(([name, label]) => (
              <label key={name}>
                {label}
                <input name={name} required type={name === "email" ? "email" : "text"} maxLength={180} />
              </label>
            ))}
          </div>
          <label>
            What’s your main business challenge?
            <textarea name="challenge" required maxLength={1400} rows={3} />
          </label>
          <div className="fields">
            <label>
              Contact preference
              <select name="preference" onChange={(e) => prefer(e.target.value === "Phone")}>
                <option>Email</option>
                <option>Phone</option>
              </select>
            </label>
            <label>
              Phone {phone ? "" : "(optional)"}
              <input type="tel" required={phone} name="phone" maxLength={40} />
            </label>
            {type === "Strategy session" && (
              <label>
                Preferred time and time zone (optional)
                <input name="preferredTime" maxLength={180} />
              </label>
            )}
          </div>
          <label>
            <input required name="consent" type="checkbox" />
            Marvoz may store my details with this report and contact me about this request.
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="gtm-btn primary" disabled={pending || preview}>
            {preview
              ? "Client preview · submission disabled"
              : pending
                ? "Saving…"
                : type === "Strategy session"
                  ? "Request my GTM strategy session"
                  : "Request my detailed growth roadmap"}
          </button>
        </form>
      )}
    </section>
  );
}
