import { lazy, Suspense, useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./lib/supabaseClient";
import { getCityForCoordinates, getCurrentLocation } from "./lib/location";
import "./App.css";

const MapView = lazy(() => import("./components/MapView"));

const BRAND = "Local Services"; // change to your app's name

/* ---------- Content ---------- */

const SERVICES = [
  { icon: "⚡", title: "Electrical", text: "Repairs, wiring, installations, and safety checks — skill-verified pros." },
  { icon: "🧹", title: "Cleaning", text: "One-time, recurring, deep cleans; transparent pricing and ratings." },
  { icon: "🔨", title: "Carpentry & Handyman", text: "Repairs, installations, custom work — quoted by verified craftsmen." },
];

// Used for both "what assistance do you need" and "what is your profession"
const SERVICE_OPTIONS = [
  { icon: "⚡", name: "Electrical" },
  { icon: "🧹", name: "Cleaning" },
  { icon: "🔨", name: "Carpentry & Handyman" },
  { icon: "🚿", name: "Plumbing" },
  { icon: "🔧", name: "Appliance repair" },
  { icon: "🌿", name: "Landscaping" },
  { icon: "➕", name: "Other" },
];

// Workers can ONLY choose from these — no "Other", no free text.
// Customers can still pick "Other" for a service (see SERVICE_OPTIONS).
const WORKER_OPTIONS = SERVICE_OPTIONS.filter((o) => o.name !== "Other");

const EXISTING = [
  "Offline searching and referrals",
  "Online discovery with inconsistent options",
  "Limited comparison tools and opaque pricing",
  "Many platforms force fixed worker schedules",
];

const PROPOSED = [
  "Flexible worker availability and part-time opportunities",
  "Transparent quotations and easy price comparison",
  "Curated nearby worker discovery with skill verification",
  "Streamlined booking flow for urgent and scheduled work",
];

const STEPS = [
  { icon: "📋", label: "Select service" },
  { icon: "📝", label: "Describe problem" },
  { icon: "📍", label: "Enter location" },
  { icon: "🗓️", label: "Choose date & urgency" },
  { icon: "👥", label: "Compare workers" },
];

const URGENCY = [
  { id: "normal", name: "Flexible / Normal", tag: "Standard pricing", text: "Book whenever it suits you at standard pricing." },
  { id: "scheduled", name: "Scheduled", tag: "Standard pricing", text: "Standard pricing with confirmed time windows." },
  { id: "sameday", name: "Same-day", tag: "Urgency premium", text: "An urgency premium is applied for same-day work." },
  { id: "emergency", name: "Emergency", tag: "Higher premium", text: "A higher premium applies for immediate response." },
];

/* ---------- Small reusable pieces ---------- */

function Section({ id, title, intro, alt, children }) {
  return (
    <section id={id} className={`section ${alt ? "section-alt" : ""}`}>
      <div className="container">
        <h2>{title}</h2>
        {intro && <p className="intro">{intro}</p>}
        {children}
      </div>
    </section>
  );
}

function Card({ icon, title, text }) {
  return (
    <div className="card">
      {icon && <span className="card-icon">{icon}</span>}
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function ChoiceGrid({ selected, onSelect, options = SERVICE_OPTIONS }) {
  return (
    <div className="choice-grid job-tile-grid">
      {options.map((o) => (
        <button
          key={o.name}
          className={`choice ${selected === o.name ? "selected" : ""}`}
          onClick={() => onSelect(o.name)}
        >
          <span className="choice-icon">{o.icon}</span>
          {o.name}
        </button>
      ))}
    </div>
  );
}

/* ---------- Date helpers + calendar popup ---------- */

const MAX_DAYS_AHEAD = 7; // scheduled bookings: today up to 7 days ahead

const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const formatDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};

function CalendarModal({ selected, onSelect, onClose }) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const max = new Date(today);
  max.setDate(max.getDate() + MAX_DAYS_AHEAD);

  const [view, setView] = useState({ y: today.getFullYear(), m: today.getMonth() });

  // Close on Escape
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const first = new Date(view.y, view.m, 1);
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells = [
    ...Array(first.getDay()).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const idx = view.y * 12 + view.m;
  const canPrev = idx > today.getFullYear() * 12 + today.getMonth();
  const canNext = idx < max.getFullYear() * 12 + max.getMonth();
  const shift = (n) => {
    const d = new Date(view.y, view.m + n, 1);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  };

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Pick a date" onClick={(e) => e.stopPropagation()}>
        <h3>Schedule your booking</h3>

        <div className="cal-head">
          <button className="cal-nav" disabled={!canPrev} onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <strong>{first.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>
          <button className="cal-nav" disabled={!canNext} onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>

        <div className="cal-grid">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
            <span key={d} className="cal-dow">{d}</span>
          ))}
          {cells.map((d, i) => {
            if (!d) return <span key={`blank-${i}`} />;
            const date = new Date(view.y, view.m, d);
            const iso = toISO(date);
            const unavailable = date < today || date > max;
            return (
              <button
                key={iso}
                className={`cal-day ${selected === iso ? "selected" : ""} ${iso === toISO(today) ? "today" : ""}`}
                disabled={unavailable}
                onClick={() => onSelect(iso)}
              >
                {d}
              </button>
            );
          })}
        </div>

        <p className="cal-note">You can schedule up to {MAX_DAYS_AHEAD} days ahead.</p>
        <button className="btn btn-outline btn-small" onClick={onClose}>Cancel</button>
      </div>
    </div>,
    document.body
  );
}

// Urgency dropdown; choosing "Scheduled" opens the calendar popup
function UrgencyField({ urgency, setUrgency, date, setDate, onChange }) {
  const [open, setOpen] = useState(false);

  const handleChange = (e) => {
    const value = e.target.value;
    setUrgency(value);
    if (value === "scheduled") setOpen(true);
    else setDate("");
    onChange?.();
  };

  return (
    <>
      <label>
        Urgency
        <select value={urgency} onChange={handleChange}>
          {URGENCY.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </label>

      {urgency === "scheduled" && (
        <button type="button" className="date-btn" onClick={() => setOpen(true)}>
          📅 {date ? formatDate(date) : "Pick a date (within 7 days)"}
        </button>
      )}

      {open && (
        <CalendarModal
          selected={date}
          onSelect={(d) => { setDate(d); setOpen(false); onChange?.(); }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/* ---------- Hero booking card ---------- */

function BookingCard({ onRequireAuth }) {
  const [service, setService] = useState("Electrical");
  const [urgency, setUrgency] = useState("normal");
  const [date, setDate] = useState("");
  const [done, setDone] = useState(false);
  const chosen = URGENCY.find((u) => u.id === urgency);
  const ready = urgency !== "scheduled" || date;

  return (
    <div className="booking">
      <h3>Book a professional</h3>

      <label>
        Service
        <select value={service} onChange={(e) => { setService(e.target.value); setDone(false); }}>
          {SERVICE_OPTIONS.filter((s) => s.name !== "Other").map((s) => (
            <option key={s.name}>{s.name}</option>
          ))}
        </select>
      </label>

      <label>
        Describe the problem
        <textarea rows="2" placeholder="e.g. Ceiling fan stopped working" onChange={() => setDone(false)} />
      </label>

      <label>
        Location
        <input type="text" placeholder="Enter your area" onChange={() => setDone(false)} />
      </label>

      <UrgencyField
        urgency={urgency}
        setUrgency={setUrgency}
        date={date}
        setDate={setDate}
        onChange={() => setDone(false)}
      />

      <p className="hint">{chosen.tag} · final price shown before confirmation</p>

      <button className="btn" disabled={!ready} onClick={() => { setDone(false); onRequireAuth(); }}>Compare workers</button>
      {done && (
        <p className="success">
          ✅ Looking for verified {service.toLowerCase()} pros near you…
          {urgency === "scheduled" && ` Scheduled for ${formatDate(date)}.`}
        </p>
      )}
    </div>
  );
}

/* ---------- Pricing tabs ---------- */

function Pricing() {
  const [active, setActive] = useState("normal");
  const current = URGENCY.find((u) => u.id === active);

  return (
    <>
      <div className="tabs">
        {URGENCY.map((u) => (
          <button key={u.id} className={`tab ${active === u.id ? "active" : ""}`} onClick={() => setActive(u.id)}>
            {u.name}
          </button>
        ))}
      </div>
      <div className="pricing-panel">
        <span className="pill">{current.tag}</span>
        <p>{current.text}</p>
      </div>
      <p className="note">
        Workers send quotations within pricing guidelines; the final price is shown before confirmation.
      </p>
    </>
  );
}

/* ---------- Page: choose role ---------- */

function AuthChoicePage({ onLogin, onSignUp, onBack }) {
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Get started with {BRAND}</h1>
      <p className="intro">Choose whether you want to log in or create an account.</p>

      <div className="role-grid">
        <button className="role-card" onClick={onLogin}>
          <span className="role-icon">🔐</span>
          <h3>Log in</h3>
          <p>Continue with your email and password.</p>
        </button>

        <button className="role-card" onClick={onSignUp}>
          <span className="role-icon">✨</span>
          <h3>Sign up</h3>
          <p>Create a customer or worker account.</p>
        </button>
      </div>
    </div>
  );
}

function RolePage({ onPick, onBack }) {
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Create an account</h1>
      <p className="intro">Choose how you want to use {BRAND}.</p>
      <div className="role-grid">
        <button className="role-card" onClick={() => onPick("customerSignup")}>
          <span className="role-icon">🙋</span>
          <h3>I'm a customer</h3>
          <p>Find professionals for repairs, cleaning, and other services.</p>
        </button>
        <button className="role-card" onClick={() => onPick("worker")}>
          <span className="role-icon">👷</span>
          <h3>I'm a worker</h3>
          <p>List your skills, availability, and service area.</p>
        </button>
      </div>
    </div>
  );
}

function LoginPage({ onBack, onSubmit, error }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Log in</h1>
      <p className="intro">Enter your email and password to continue.</p>
      <form className="form-card" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true);
        try { await onSubmit({ email, password }); }
        finally { setBusy(false); }
      }}>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
      </form>
    </div>
  );
}

function CustomerSignupPage({ onBack, onSubmit, notice }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Create your customer account</h1>
      <form className="form-card" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setError("");
        try { await onSubmit({ name, phone, email, password }); setDone(true); }
        catch (submitError) { setError(submitError.message); }
        finally { setBusy(false); }
      }}>
        <label>Full name<input autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Phone number<input type="tel" autoComplete="tel" required value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {done && notice && <p className="success" role="status">{notice}</p>}
        <button className="btn" disabled={busy || done}>{busy ? "Creating account…" : done ? "Account created" : "Sign up as a customer"}</button>
      </form>
    </div>
  );
}

/* ---------- Page: customer ---------- */

function CustomerPage({ onBack, onSubmit, onRequireAuth, title = "What kind of assistance are you looking for?" }) {
  const [service, setService] = useState("");
  const [otherText, setOtherText] = useState("");
  const [problem, setProblem] = useState("");
  const [location, setLocation] = useState("");
  const [urgency, setUrgency] = useState("normal");
  const [date, setDate] = useState("");
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [error, setError] = useState("");

  const serviceName = service === "Other" ? otherText.trim() : service;
  const ready = serviceName && problem.trim() && location.trim() && (urgency !== "scheduled" || date);

  return (
    <div className="page container">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <h1 className="page-title">{title}</h1>

      <ChoiceGrid selected={service} onSelect={(s) => { setService(s); setDone(false); onRequireAuth?.(); }} />

      {service === "Other" && (
        <input
          className="text-input"
          type="text"
          placeholder="Tell us what kind of help you need"
          value={otherText}
          onChange={(e) => { setOtherText(e.target.value); setDone(false); }}
        />
      )}

      {service && (
        <div className="form-card">
          <h3>Tell us a bit more</h3>

          <label>
            Describe the problem
            <textarea rows="3" value={problem} onChange={(e) => { setProblem(e.target.value); setDone(false); }} placeholder="e.g. Ceiling fan stopped working" />
          </label>

          <label>
            Service address or area
            <input type="text" value={location} onChange={(e) => { setLocation(e.target.value); setDone(false); }} placeholder="e.g. Arera Colony, Bhopal" />
          </label>
          <p className="hint">We’ll ask for your current location each time you send a request so we can match workers in your city. Your entered service area and city are shared with matching workers.</p>

          <UrgencyField
            urgency={urgency}
            setUrgency={setUrgency}
            date={date}
            setDate={setDate}
            onChange={() => setDone(false)}
          />

          <button className="btn" disabled={!ready || saving || done} onClick={async () => {
            setSaving(true); setLocating(true); setError("");
            setCurrentLocation(null);
            try {
              const coordinates = await getCurrentLocation();
              setCurrentLocation(coordinates);
              const city = await getCityForCoordinates(coordinates);
              setCurrentLocation({ ...coordinates, city });
              setLocating(false);
              await onSubmit({
                service: serviceName,
                problem,
                location: location.trim(),
                city,
                urgency,
                scheduled_date: date || null,
              });
              setDone(true);
            } catch (submitError) {
              setError(submitError.message || "Could not send your request. Please try again.");
            } finally {
              setLocating(false);
              setSaving(false);
            }
          }}>{locating ? "Checking your location…" : saving ? "Sending request…" : done ? "Request sent" : "Find workers"}</button>

          {error && <p className="form-error" role="alert">{error}</p>}
          {currentLocation && (
            <Suspense fallback={<p className="hint">Loading map preview…</p>}>
              <MapView location={currentLocation} />
            </Suspense>
          )}

          {done && (
            <p className="success">
              ✅ Your request has been sent to approved {serviceName.toLowerCase()} workers in {currentLocation?.city || "your city"}.
              {urgency === "scheduled" && ` Scheduled for ${formatDate(date)}.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Page: worker ---------- */

function WorkerPage({ onBack, onSubmit, notice }) {
  const [profession, setProfession] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [availability, setAvailability] = useState("Anytime");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [experience, setExperience] = useState("");
  const [pricing, setPricing] = useState("");
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const professionName = profession;
  const ready = professionName && name.trim() && phone.trim() && area.trim() && email.trim() && password.length >= 6;

  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">What is your profession?</h1>

      <ChoiceGrid selected={profession} options={WORKER_OPTIONS} onSelect={(p) => { setProfession(p); setDone(false); }} />
      <p className="hint">Choose one of the available professions — there is no custom option.</p>

      {profession && (
        <div className="form-card">
          <h3>Create your worker profile</h3>

          <label>
            Full name
            <input type="text" value={name} onChange={(e) => { setName(e.target.value); setDone(false); }} />
          </label>

          <label>
            Phone number
            <input type="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setDone(false); }} />
          </label>

          <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Password<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>

          <label>
            Area you work in
            <input type="text" value={area} onChange={(e) => { setArea(e.target.value); setDone(false); }} placeholder="e.g. Arera Colony, Bhopal" />
          </label>
          <p className="hint">Include your city as a comma-separated part of the area (for example, “Arera Colony, Bhopal”) to receive matching requests across that city.</p>

          <label>
            When can you work?
            <select value={availability} onChange={(e) => setAvailability(e.target.value)}>
              {["Anytime", "Weekdays", "Weekends", "Evenings only", "Part-time"].map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>

          <label>Years of experience<input type="number" min="0" value={experience} onChange={(e) => setExperience(e.target.value)} /></label>
          <label>Starting price (INR)<input type="number" min="0" value={pricing} onChange={(e) => setPricing(e.target.value)} placeholder="e.g. 500" /></label>

          <button className="btn" disabled={!ready || saving} onClick={async () => {
            setSaving(true); setError("");
            try { await onSubmit({ name, phone, email, password, profession: professionName, area, availability, experience, pricing }); setDone(true); }
            catch (e) { setError(e.message); }
            finally { setSaving(false); }
          }}>{saving ? "Creating account…" : "Create worker account"}</button>

          <p className="hint">Worker profiles are submitted for review and start as pending approval.</p>
          {notice && <p className="success" role="status">{notice}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}

          {done && (
            <p className="success">
              ✅ Thanks, {name}! Your {professionName.toLowerCase()} profile is submitted. Our team will verify your skills soon.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Page: customer — My Requests ---------- */
/* Shows the customer's own requests with every worker reply.
   Phone is only returned by the RPC after that worker is accepted. */

function CustomerRequestsPage({ onBack }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [live, setLive] = useState(false);
  const [rating, setRating] = useState({});
  const [reviewText, setReviewText] = useState({});

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    setError("");
    const { data, error: rpcError } = await supabase.rpc("get_my_requests_with_responses");
    if (rpcError) setError(rpcError.message);
    else setRequests(data || []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  /* Live updates: a worker replying, or a request status changing,
     refreshes this list without a page reload. Realtime only sends rows
     the customer is allowed to read (replies to their own requests), and
     worker_request_responses must be in the realtime publication —
     see supabase-live-updates.sql. */
  useEffect(() => {
    const channel = supabase
      .channel("my-requests-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "worker_request_responses" }, () => {
        setNotice("New worker reply — list updated.");
        void load(true);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "service_requests" }, () => {
        void load(true);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setLive(true);
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setLive(false);
          setError("Live updates are unavailable. Use Refresh to check for new replies.");
          setLoading(false);
        }
      });

    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const act = async (requestId, fn, ...args) => {
    setSavingId(requestId); setError(""); setNotice("");
    const { error: rpcError } = await supabase.rpc(fn, ...args);
    if (rpcError) setError(rpcError.message);
    else { setNotice("Done."); await load(); }
    setSavingId(null);
  };

  const submitReview = async (request) => {
    const r = Number(rating[request.request_id]);
    if (!r || r < 1 || r > 5) { setError("Pick a rating from 1 to 5 stars."); return; }
    setSavingId(request.request_id); setError(""); setNotice("");
    const { data: { user } } = await supabase.auth.getUser();
    const { error: insertError } = await supabase.from("service_reviews").insert({
      request_id: request.request_id,
      customer_id: user.id,
      worker_id: request.accepted_by,
      rating: r,
      comment: reviewText[request.request_id] || null,
    });
    if (insertError) setError(insertError.message);
    else { setNotice("Thanks — your review was saved."); await load(); }
    setSavingId(null);
  };

  return (
    <div className="page container">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <div className="dashboard-heading">
        <div>
          <h1 className="page-title">My requests</h1>
          <p className="intro">Worker replies, prices and — once you accept someone — their phone number.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className="hint">{live ? "● Live" : "○ Not live"}</span>
          <button className="btn btn-outline btn-small" onClick={() => void load()} disabled={loading}>Refresh</button>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
      {loading && <p className="hint">Loading your requests…</p>}
      {!loading && requests.length === 0 && (
        <div className="empty-state"><h2>No requests yet</h2><p>Send a request from the home page and worker replies will appear here.</p></div>
      )}
      {requests.map((request) => {
        const accepted = (request.responses || []).find((r) => r.worker_id === request.accepted_by);
        return (
          <div key={request.request_id} className="form-card" style={{ marginBottom: 20 }}>
            <h3>{request.service} · {request.status}</h3>
            <p>{request.description}</p>
            <p className="hint">{request.area}, {request.city}{request.scheduled_date ? ` · ${formatDate(request.scheduled_date)}` : ""} · {request.urgency}</p>
            {accepted && (
              <p className="success">Accepted by {accepted.worker_name || "your worker"}{accepted.worker_phone ? ` · 📞 ${accepted.worker_phone}` : ""}. Contact them to confirm a time.</p>
            )}
            <h4 style={{ marginTop: 16 }}>Worker replies ({(request.responses || []).length})</h4>
            {(request.responses || []).length === 0 && <p className="hint">No replies yet — approved workers in your city will see this request live.</p>}
            {(request.responses || []).map((r) => (
              <div key={r.worker_id} style={{ borderTop: "1px solid var(--border)", paddingTop: 10, marginTop: 10 }}>
                <strong>{r.worker_name || "Worker"}</strong>
                <span className="table-subtext">{r.experience ? `${r.experience} yrs experience` : ""}{r.starting_price ? ` · from ₹${r.starting_price}` : ""}</span>
                <p>{r.status === "counteroffer" ? `Offer: ₹${r.offer_price}` : r.status === "accepted" ? "Accepted" : "Rejected"}{r.message ? ` — ${r.message}` : ""}</p>
                {request.status === "open" && r.status === "counteroffer" && (
                  <button className="btn btn-small" disabled={savingId === request.request_id} onClick={() => act(request.request_id, "accept_counteroffer", { p_request_id: request.request_id, p_worker_id: r.worker_id })}>Accept ₹{r.offer_price}</button>
                )}
              </div>
            ))}
            <div className="request-actions" style={{ marginTop: 16 }}>
              {request.status === "accepted" && (
                <button className="btn btn-small" disabled={savingId === request.request_id} onClick={() => act(request.request_id, "complete_service_request", { p_request_id: request.request_id })}>Mark complete</button>
              )}
              {(request.status === "open" || request.status === "accepted") && (
                <button className="btn btn-small btn-danger" disabled={savingId === request.request_id} onClick={() => { if (window.confirm("Cancel this request?")) void act(request.request_id, "cancel_service_request", { p_request_id: request.request_id }); }}>Cancel request</button>
              )}
            </div>
            {request.status === "completed" && accepted && (
              <div style={{ marginTop: 16 }}>
                <h4>Rate {accepted.worker_name || "your worker"}</h4>
                <div style={{ display: "flex", gap: 6 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" className={`btn btn-small ${rating[request.request_id] === n ? "" : "btn-outline"}`} onClick={() => setRating((c) => ({ ...c, [request.request_id]: n }))}>{n}★</button>
                  ))}
                </div>
                <textarea rows="2" placeholder="How was the work? (optional)" value={reviewText[request.request_id] || ""} onChange={(e) => setReviewText((c) => ({ ...c, [request.request_id]: e.target.value }))} style={{ width: "100%", marginTop: 8 }} />
                <button className="btn btn-small" style={{ marginTop: 8 }} disabled={savingId === request.request_id} onClick={() => submitReview(request)}>Submit review</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function WorkerDashboard({ user }) {
  const [workerProfile, setWorkerProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [responses, setResponses] = useState({});
  const [offers, setOffers] = useState({});
  const [openOffer, setOpenOffer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async () => {
    const { data: worker, error: workerError } = await supabase
      .from("worker_profiles")
      .select("area, approval_status, skills")
      .eq("id", user.id)
      .maybeSingle();
    setError("");
    if (workerError) { setError(workerError.message); setLoading(false); return; }
    setWorkerProfile(worker);
    // Approval is skipped for now — workers see matching requests
    // without waiting for approval, so Accept / Bargain can be tested.
    // To bring approval back later, re-add the
    //   if (worker?.approval_status !== "approved") { ... return; }
    // check here, in the SQL policies, and in accept_service_request.

    const [{ data: jobs, error: jobsError }, { data: ownResponses, error: responsesError }] = await Promise.all([
      supabase.from("service_requests").select("id, customer_id, service, description, area, city, urgency, scheduled_date, status, accepted_by, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("worker_request_responses").select("request_id, status, offer_price, message")
        .eq("worker_id", user.id),
    ]);
    if (jobsError || responsesError) {
      setError(jobsError?.message || responsesError?.message || "Could not load requests.");
    } else {
      setRequests(jobs || []);
      setResponses(Object.fromEntries((ownResponses || []).map((response) => [response.request_id, response])));
    }
    setLoading(false);
  }, [user.id]);

  useEffect(() => {
    const channel = supabase
      .channel(`service-requests-${user.id}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "service_requests",
      }, () => { void loadRequests(); })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void loadRequests();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setError("Live request updates are unavailable. Use Refresh to check for new requests.");
          setLoading(false);
        }
      });

    return () => { void supabase.removeChannel(channel); };
  }, [user.id, loadRequests]);

  const respond = async (requestId, status, offer = null) => {
    setSavingId(requestId); setError(""); setNotice("");
    const result = status === "accepted"
      ? await supabase.rpc("accept_service_request", { p_request_id: requestId })
      : await supabase.from("worker_request_responses").upsert({
        request_id: requestId,
        worker_id: user.id,
        status,
        offer_price: status === "counteroffer" ? Number(offer?.price) : null,
        message: status === "counteroffer" ? (offer?.message || null) : null,
      }, { onConflict: "request_id,worker_id" });
    const saveError = result.error;
    if (saveError) setError(saveError.message);
    else {
      setNotice(status === "counteroffer" ? "Your counteroffer was sent." : `Request ${status}.`);
      setOpenOffer(null);
      await loadRequests();
    }
    setSavingId(null);
  };

  return (
    <div className="page container">
      <div className="dashboard-heading">
        <div>
          <h1 className="page-title">Service requests near you</h1>
          <p className="intro">Live requests matching your city and service area: {workerProfile?.area || "area not set"}</p>
        </div>
        <button className="btn btn-outline btn-small" onClick={() => { setLoading(true); void loadRequests(); }} disabled={loading}>Refresh</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
      {workerProfile && workerProfile.approval_status !== "approved" && (
        <p className="hint">Approval is skipped for now — you can accept and bargain on requests straight away.</p>
      )}
      {!loading && requests.length === 0 && (
        <div className="empty-state"><h2>No matching requests in your city yet</h2><p>New requests for your listed services in {workerProfile.area} will appear here live.</p></div>
      )}
      {loading && <p className="hint">Loading nearby requests…</p>}
      <div className="request-table-wrap">
        {requests.length > 0 && <table className="request-table">
          <thead><tr><th>Service</th><th>Customer request</th><th>Area / time</th><th>Response</th><th>Actions</th></tr></thead>
          {requests.map((request) => {
          const response = responses[request.id];
          const offer = offers[request.id] || { price: "", message: "" };
          return (
            <tbody key={request.id}>
              <tr>
                <td><strong>{request.service}</strong><span className="table-subtext">{request.urgency}</span></td>
                <td>{request.description}</td>
                <td>{request.area}, {request.city}<span className="table-subtext">{request.scheduled_date ? formatDate(request.scheduled_date) : "Flexible date"}</span></td>
                <td>{request.accepted_by === user.id ? "Accepted by you" : response?.status === "counteroffer" ? `Offer sent · ₹${response.offer_price}` : response?.status || "Awaiting response"}
                  {response?.message && <span className="table-subtext">{response.message}</span>}
                </td>
                <td>{request.status === "open" ? <div className="request-actions">
                  <button className="btn btn-small" disabled={savingId === request.id} onClick={() => respond(request.id, "accepted")}>Accept</button>
                  <button className="btn btn-small btn-outline" disabled={savingId === request.id} onClick={() => setOpenOffer(openOffer === request.id ? null : request.id)}>Bargain</button>
                  <button className="btn btn-small btn-danger" disabled={savingId === request.id} onClick={() => respond(request.id, "rejected")}>Reject</button>
                </div> : "Closed"}</td>
              </tr>
              {openOffer === request.id && request.status === "open" && <tr className="offer-table-row"><td colSpan="5"><form className="offer-form" onSubmit={(event) => {
                event.preventDefault(); respond(request.id, "counteroffer", offer);
              }}>
                <label>Your price (INR)<input type="number" min="1" required value={offer.price} onChange={(event) => setOffers((current) => ({ ...current, [request.id]: { ...offer, price: event.target.value } }))} /></label>
                <label>Message (optional)<textarea rows="2" value={offer.message} onChange={(event) => setOffers((current) => ({ ...current, [request.id]: { ...offer, message: event.target.value } }))} placeholder="Explain your offer" /></label>
                <button className="btn btn-small" disabled={savingId === request.id}>{savingId === request.id ? "Sending…" : "Send counteroffer"}</button>
              </form></td></tr>}
            </tbody>
          );
          })}
        </table>}
      </div>
    </div>
  );
}

/* ---------- Page: profile ---------- */

function ProfilePage({ user, onBack }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [availability, setAvailability] = useState("Anytime");
  const [experience, setExperience] = useState("");
  const [pricing, setPricing] = useState("");
  const [skill, setSkill] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("get_my_profile_stats");
    if (rpcError) setError(rpcError.message);
    else if (data && data[0]) {
      const s = data[0];
      setStats(s);
      setName(s.full_name || "");
      setPhone(s.phone || "");
      setArea(s.area || "");
      setAvailability(s.availability || "Anytime");
      setExperience(s.experience ?? "");
      setPricing(s.pricing ?? "");
      setSkill(
        s.skills && WORKER_OPTIONS.some((o) => o.name === s.skills[0])
          ? s.skills[0]
          : WORKER_OPTIONS[0].name
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError(""); setNotice("");
    const { error: rpcError } = await supabase.rpc("update_my_profile", {
      p_full_name: name.trim() || null,
      p_phone: phone.trim() || null,
      p_skills: stats?.role === "worker" && skill.trim() ? [skill.trim()] : null,
      p_area: stats?.role === "worker" ? (area.trim() || null) : null,
      p_availability: stats?.role === "worker" ? availability : null,
      p_experience: stats?.role === "worker" && experience !== "" ? Number(experience) : null,
      p_pricing: stats?.role === "worker" && pricing !== "" ? Number(pricing) : null,
    });
    if (rpcError) setError(rpcError.message);
    else { setNotice("Profile saved."); await load(); }
    setSaving(false);
  };

  if (loading) return <div className="page container"><p className="hint">Loading your profile…</p></div>;
  if (!stats) return <div className="page container"><p className="form-error" role="alert">{error || "Could not load your profile."}</p></div>;

  const isWorker = stats.role === "worker";
  return (
    <div className="page container">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <h1 className="page-title">My profile</h1>
      <p className="intro">{user.email} · {isWorker ? "Worker" : "Customer"}{isWorker && stats.approval_status ? ` · ${stats.approval_status}` : ""}</p>

      <div className="grid grid-3" style={{ marginBottom: 20 }}>
        <div className="card"><h3>{isWorker ? stats.works_done : stats.requests_completed}</h3><p>{isWorker ? "Works done" : "Jobs completed"}</p></div>
        <div className="card"><h3>{isWorker ? stats.works_accepted : stats.requests_sent}</h3><p>{isWorker ? "Jobs accepted" : "Requests sent"}</p></div>
        <div className="card"><h3>{stats.avg_rating ? `${stats.avg_rating}★` : "—"}</h3><p>{isWorker ? `Rating · ${stats.review_count} review${stats.review_count === 1 ? "" : "s"}` : "Your rating as a worker"}</p></div>
      </div>

      <form className="form-card" onSubmit={save}>
        <h3>Edit profile</h3>
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Phone number<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required /></label>
        {isWorker && (
          <>
            <label>Profession / skill
              <select value={skill} onChange={(e) => setSkill(e.target.value)}>
                {WORKER_OPTIONS.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
              </select>
            </label>
            <p className="hint">Choose one of the available professions — there is no custom option.</p>
            <label>Area you work in<input value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Arera Colony, Bhopal" /></label>
            <label>When can you work?<select value={availability} onChange={(e) => setAvailability(e.target.value)}>{["Anytime", "Weekdays", "Weekends", "Evenings only", "Part-time"].map((a) => <option key={a}>{a}</option>)}</select></label>
            <label>Years of experience<input type="number" min="0" value={experience} onChange={(e) => setExperience(e.target.value)} /></label>
            <label>Starting price (INR)<input type="number" min="0" value={pricing} onChange={(e) => setPricing(e.target.value)} placeholder="e.g. 500" /></label>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success" role="status">{notice}</p>}
        <button className="btn" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
      </form>

      {isWorker && (
        <div style={{ marginTop: 24 }}>
          <h3>Reviews</h3>
          {(stats.reviews || []).length === 0 && <p className="hint">No reviews yet — they will appear here after you complete jobs.</p>}
          {(stats.reviews || []).map((r, i) => (
            <div key={i} className="form-card" style={{ marginTop: 12 }}>
              <strong>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</strong>
              <span className="table-subtext">{r.customer_name || "Customer"}</span>
              {r.comment && <p>{r.comment}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- App ---------- */

export default function App() {
  const [view, setView] = useState("home"); // home | authChoice | login | role | customerSignup | worker | myRequests | profile
  const [menuOpen, setMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem("local-services-theme") === "dark");
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setProfile(null); setProfileLoading(false); return; }
    let current = true;
    setProfileLoading(true);
    supabase.from("profiles").select("role, full_name, phone").eq("id", session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        if (error) setAuthError(error.message);
        setProfile(data || { role: session.user.user_metadata?.role });
        setProfileLoading(false);
      });
    return () => { current = false; };
  }, [session]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    window.localStorage.setItem("local-services-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  const ensureProfile = async (user, details, role) => {
    const { error } = await supabase.from("profiles").upsert({
      id: user.id, full_name: details.name, phone: details.phone, role,
    }, { onConflict: "id" });
    if (error) throw error;
  };

  const signUp = async ({ role, ...details }) => {
    setAuthError("");
    const { data, error } = await supabase.auth.signUp({
      email: details.email,
      password: details.password,
      options: { data: {
        role, full_name: details.name, phone: details.phone,
        skills: details.profession ? [details.profession] : [],
        experience: details.experience === "" ? 0 : Number(details.experience),
        pricing: details.pricing === "" ? null : Number(details.pricing),
        area: details.area || null, availability: details.availability || null,
      } },
    });
    if (error) throw error;
    if (!data.user) throw new Error("Account could not be created. Please try again.");
    if (data.session) {
      await ensureProfile(data.user, details, role);
      setSession(data.session);
      setView("home");
      return;
    }
    setAuthError("Check your email to confirm your account before logging in.");
  };

  const submitWorker = async (details) => signUp({ ...details, role: "worker" });
  const submitCustomerSignup = async (details) => signUp({ ...details, role: "customer" });

  const submitCustomerRequest = async (request) => {
    if (!session) { setView("authChoice"); return; }
    const { error } = await supabase.from("service_requests").insert({
      customer_id: session.user.id,
      service: request.service,
      description: request.problem,
      area: request.location,
      city: request.city,
      urgency: request.urgency,
      scheduled_date: request.scheduled_date,
    });
    if (error) throw error;
    setAuthError("");
    setView("myRequests");
  };

  const handleLogin = async ({ email, password }) => {
    setAuthError("");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const { data: savedProfile, error: profileError } = await supabase.from("profiles")
      .select("role").eq("id", data.user.id).maybeSingle();
    if (profileError) throw profileError;
    if (!savedProfile?.role && !data.user.user_metadata?.role) throw new Error("Your account has no customer or worker role. Contact support.");
    setView("home");
  };
  
  // Always start a new page at the top
  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  // Go to the home page, then scroll to a section
  const goTo = (id) => (e) => {
    e.preventDefault();
    setMenuOpen(false);
    setView("home");
    setTimeout(() => {
      if (id === "top") window.scrollTo({ top: 0, behavior: "smooth" });
      else document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    }, 0);
  };

  return (
    <>
      {/* Header */}
      <header className="nav">
        <div className="container nav-inner">
          <a href="#top" className="logo" onClick={goTo("top")}>{BRAND}</a>
          <button className="menu-btn" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu">☰</button>
          <nav className={menuOpen ? "open" : ""}>
            {!session && <button className="btn btn-small" onClick={() => { setView("authChoice"); setAuthError(""); setMenuOpen(false); }}>
              Get Started
            </button>}
            {session && profile?.role === "customer" && (
              <button className="btn btn-small" onClick={() => { setView(view === "myRequests" ? "home" : "myRequests"); setMenuOpen(false); }}>
                {view === "myRequests" ? "New request" : "My Requests"}
              </button>
            )}
            {session && (
              <button className="btn btn-small btn-outline" onClick={() => { setView("profile"); setMenuOpen(false); }}>
                👤 Profile
              </button>
            )}
            {session ? <button className="btn btn-small btn-outline" onClick={async () => { await supabase.auth.signOut(); setSession(null); setView("home"); }}>Sign out</button> :
              null}
          </nav>
        </div>
      </header>

      {session && profileLoading && <div className="page container"><p className="hint">Loading your account…</p></div>}
      {session && !profileLoading && profile?.role === "worker" && view !== "profile" && <WorkerDashboard user={session.user} />}
      {session && !profileLoading && !profile?.role && <div className="page container"><h1 className="page-title">Account role not found</h1><p className="intro">Your profile needs a customer or worker role before you can continue.</p></div>}
      {session && !profileLoading && profile?.role === "customer" && view === "myRequests" && (
        <CustomerRequestsPage onBack={() => setView("home")} />
      )}
      {session && !profileLoading && view === "profile" && (
        <ProfilePage user={session.user} onBack={() => setView("home")} />
      )}

      {!session && view === "authChoice" && <AuthChoicePage
        onBack={() => setView("home")}
        onLogin={() => { setAuthError(""); setView("login"); }}
        onSignUp={() => { setAuthError(""); setView("role"); }}
      />}
      {!session && view === "login" && <LoginPage
        onBack={() => setView("authChoice")}
        error={authError}
        onSubmit={async (form) => {
          try { await handleLogin(form); }
          catch (error) { setAuthError(error.message || "Could not log in. Please try again."); }
        }}
      />}
      {!session && view === "role" && <RolePage onBack={() => setView("authChoice")} onPick={setView} />}
      {!session && view === "customerSignup" && <CustomerSignupPage
        onBack={() => setView("role")}
        notice={authError}
        onSubmit={submitCustomerSignup}
      />}
      {!session && view === "worker" && <WorkerPage onBack={() => setView("role")} onSubmit={submitWorker} notice={authError} />}

      {((!session && view === "home") || (session && !profileLoading && profile?.role === "customer" && view !== "myRequests" && view !== "profile")) && (
        <main id="top">
          {/* Hero */}
          <section className="hero">
            <div className="container hero-grid">
              <div>
                <h1>Trusted local professionals, one tap away.</h1>
                <p className="lead">
                  A digital marketplace for discovering and hiring nearby service providers — electricians,
                  cleaners, carpenters, and more. Customers connect directly with independent professionals,
                  and workers choose when they work.
                </p>
                {!session && <div className="hero-actions">
                  <button className="btn" onClick={() => setView("authChoice")}>Get started</button>
                </div>}
              </div>
              {!session && <BookingCard onRequireAuth={() => setView("authChoice")} />}
            </div>
          </section>

          {session && profile?.role === "customer" && <CustomerPage
            title="Book a professional"
            onSubmit={submitCustomerRequest}
          />}

          {/* Core services */}
          <Section id="services" title="Core Services">
            <div className="grid grid-3">
              {SERVICES.map((s) => <Card key={s.title} {...s} />)}
            </div>
            <p className="note">Plus: plumbing, appliance repair, landscaping, and more — all searchable in one app.</p>
          </Section>

          {/* Comparison */}
          <Section id="compare" title="Existing System vs Proposed System" alt>
            <div className="grid grid-2">
              <div className="panel panel-old">
                <h3>Existing System</h3>
                <ul>{EXISTING.map((i) => <li key={i}>✕ {i}</li>)}</ul>
              </div>
              <div className="panel panel-new">
                <h3>Our Proposed System</h3>
                <ul>{PROPOSED.map((i) => <li key={i}>✓ {i}</li>)}</ul>
              </div>
            </div>
          </Section>

          {/* Booking workflow */}
          <Section id="how" title="Booking Workflow"
            intro="Clear, predictable steps guide customers from task description to post-service feedback — minimizing friction and ensuring worker accountability.">
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s.label} className="step">
                  <span className="step-circle">{s.icon}</span>
                  <span className="step-num">Step {i + 1}</span>
                  <span className="step-label">{s.label}</span>
                </li>
              ))}
            </ol>
          </Section>

          {/* Pricing */}
          <Section id="pricing" title="Pricing & Urgency System" alt
            intro="We use a tiered pricing model based on booking urgency and worker quotations.">
            <Pricing />
          </Section>

        </main>
      )}

      <footer className="footer">
        <div className="container">© {new Date().getFullYear()} {BRAND}. All rights reserved.</div>
      </footer>

      <button
        className="theme-toggle"
        type="button"
        onClick={() => setDarkMode((current) => !current)}
        aria-label={`Switch to ${darkMode ? "light" : "dark"} mode`}
        aria-pressed={darkMode}
      >
        {darkMode ? "☀️ Light mode" : "🌙 Dark mode"}
      </button>
    </>
  );
}
