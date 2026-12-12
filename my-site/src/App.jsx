import { lazy, Suspense, useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./lib/supabaseClient";
import { getCityForCoordinates, getCurrentLocation } from "./lib/location";
import "./App.css";

const MapView = lazy(() => import("./components/MapView"));

const BRAND = "Homigo";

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
  // "Other" removed for now — to be added back later as a customer-only
  // custom service. Workers were already limited to these 6.
];

// Workers can ONLY choose from these — no "Other", no free text.
// (Customers use the same 6 for now; "Other" will be added back later.)
const WORKER_OPTIONS = SERVICE_OPTIONS;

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

function Section({ id, title, intro, alt, eyebrow, children }) {
  return (
    <section id={id} className={`section ${alt ? "section-alt" : ""}`}>
      <div className="container">
        {eyebrow && <p className="section-eyebrow">{eyebrow}</p>}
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

function SkeletonCard() {
  return (
    <div className="skeleton skeleton-card" aria-hidden="true">
      <div style={{ padding: 18 }}>
        <div className="skeleton skeleton-line" style={{ width: "40%" }} />
        <div className="skeleton skeleton-line" style={{ width: "80%" }} />
        <div className="skeleton skeleton-line" style={{ width: "60%" }} />
      </div>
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

/* Real distance (Haversine, km) — client-side mirror of public.distance_km().
   Used to sort the worker's requests nearest-first and to show distances
   when the server hasn't supplied one. */
const distanceKm = (lat1, lng1, lat2, lng2) => {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};
const formatDistance = (km) => km == null ? null : km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
// Price a customer accepts for a reply. Both a counteroffer and a plain
// worker acceptance store their price in offer_price (for a plain Accept
// that is the worker's starting price at the moment they accepted), so
// show that stored price — not the worker's current profile price, which
// they may have edited since. starting_price is only a fallback for
// acceptance rows created before that snapshot existed.
const replyPrice = (r) => (r.status === "counteroffer" || r.status === "accepted") ? (r.offer_price ?? r.starting_price ?? null) : null;
const acceptLabel = (r) => { const price = replyPrice(r); return price != null ? `Accept ₹${price}` : "Accept"; };
// Worker initials for avatars — module level, so both the reply cards
// AND the worker profile pop-up (which renders outside the card) can use it.
// It used to live inside the request card, which crashed the whole page
// with "initials is not defined" the moment the pop-up opened.
const initials = (name) => (name || "Worker").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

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
  const [problem, setProblem] = useState("");
  const [location, setLocation] = useState("");
  const [urgency, setUrgency] = useState("normal");
  const [date, setDate] = useState("");
  const [done, setDone] = useState(false);
  const chosen = URGENCY.find((u) => u.id === urgency);
  const ready = problem.trim() && location.trim() && (urgency !== "scheduled" || date);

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
        <textarea rows="2" placeholder="e.g. Ceiling fan stopped working" value={problem} onChange={(e) => { setProblem(e.target.value); setDone(false); }} />
      </label>

      <label>
        Location
        <input type="text" placeholder="Enter your area" value={location} onChange={(e) => { setLocation(e.target.value); setDone(false); }} />
      </label>

      <UrgencyField
        urgency={urgency}
        setUrgency={setUrgency}
        date={date}
        setDate={setDate}
        onChange={() => setDone(false)}
      />

      <p className="hint">{chosen.tag} · final price shown before confirmation</p>

      <button className="btn" disabled={!ready} onClick={() => { setDone(false); onRequireAuth({ service, problem: problem.trim(), location: location.trim(), urgency, scheduled_date: date || "" }); }}>Compare workers</button>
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

function AuthChoicePage({ onLogin, onSignUp, onBack, customerOnly }) {
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Get started with {BRAND}</h1>
      <p className="intro">{customerOnly ? "Log in or sign up as a customer to continue your booking. Your booking details are saved." : "Choose whether you want to log in or create an account."}</p>

      <div className="role-grid">
        <button className="role-card" onClick={onLogin}>
          <span className="role-icon">🔐</span>
          <h3>Log in</h3>
          <p>{customerOnly ? "Continue with your customer email and password." : "Continue with your email and password."}</p>
        </button>

        <button className="role-card" onClick={onSignUp}>
          <span className="role-icon">✨</span>
          <h3>Sign up</h3>
          <p>{customerOnly ? "Create a customer account." : "Create a customer or worker account."}</p>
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

function LoginPage({ onBack, onSubmit, error, customerOnly }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">Log in{customerOnly ? " as a customer" : ""}</h1>
      <p className="intro">{customerOnly ? "Log in with your customer account to continue your booking. Your booking details are saved and will be filled in after you log in." : "Enter your email and password to continue."}</p>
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

function CustomerPage({ onBack, onSubmit, onRequireAuth, initialDraft, title = "What kind of assistance are you looking for?" }) {
  // An old saved booking draft could still carry service "Other";
  // treat it as unpicked so the customer chooses one of the 6.
  const [service, setService] = useState(initialDraft?.service && initialDraft.service !== "Other" ? initialDraft.service : "");
  const [problem, setProblem] = useState(initialDraft?.problem || "");
  const [location, setLocation] = useState(initialDraft?.location || "");
  const [urgency, setUrgency] = useState(initialDraft?.urgency || "normal");
  const [date, setDate] = useState(initialDraft?.scheduled_date || "");
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [error, setError] = useState("");

  const serviceName = service;
  const ready = serviceName && problem.trim() && location.trim() && (urgency !== "scheduled" || date);

  return (
    <div className="page page--booking container">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <h1 className="page-title">{title}</h1>
      {initialDraft && <p className="success"><span className="check-pop">✓</span> Your booking details from before you logged in are filled in below — just check them and send.</p>}

      <ChoiceGrid selected={service} onSelect={(s) => { setService(s); setDone(false); onRequireAuth?.(); }} />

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
                latitude: coordinates.latitude,
                longitude: coordinates.longitude,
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
              <span className="check-pop">✓</span> Your request has been sent to approved {serviceName.toLowerCase()} workers in {currentLocation?.city || "your city"}.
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
  const [coords, setCoords] = useState(null);
  const [locating, setLocating] = useState(false);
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
          <button type="button" className="btn btn-small btn-outline" disabled={locating} onClick={async () => {
            setLocating(true); setError("");
            try { setCoords(await getCurrentLocation()); }
            catch (e) { setError(e.message); }
            finally { setLocating(false); }
          }}>{locating ? "Detecting location…" : coords ? "✓ Location saved — tap to update it" : "📍 Use my current location"}</button>
          <p className="hint">Your location is how nearby jobs find you — requests within 25 km show up first. Without it, matching falls back to your area text.</p>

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
            try { await onSubmit({ name, phone, email, password, profession: professionName, area, availability, experience, pricing, latitude: coords?.latitude ?? null, longitude: coords?.longitude ?? null }); setDone(true); }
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

function CustomerRequestsPage({ onBack, user }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [live, setLive] = useState(false);
  const [rating, setRating] = useState({});
  const [hoverRating, setHoverRating] = useState({});
  const [reviewText, setReviewText] = useState({});
  const [reviewsGiven, setReviewsGiven] = useState({});
  const [vanishingId, setVanishingId] = useState(null);
  const [expandedId, setExpandedId] = useState(null); // tap to expand (touch / no hover)
  const [sortBy, setSortBy] = useState("arrival"); // arrival | price | rating | jobs
  // Worker profile pop-up: { reply, request } when open, else null.
  const [profileWorker, setProfileWorker] = useState(null);
  const [workerProfile, setWorkerProfile] = useState(null);
  const [workerProfileLoading, setWorkerProfileLoading] = useState(false);
  const [workerProfileError, setWorkerProfileError] = useState("");

  // Close the pop-up on Escape, like the calendar modal.
  useEffect(() => {
    if (!profileWorker) return undefined;
    const onKey = (e) => e.key === "Escape" && setProfileWorker(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [profileWorker]);

  const openWorkerProfile = async (reply, request) => {
    setProfileWorker({ reply, request });
    setWorkerProfile(null);
    setWorkerProfileError("");
    setWorkerProfileLoading(true);
    const { data, error: rpcError } = await supabase.rpc("get_worker_public_profile", { p_worker_id: reply.worker_id });
    if (rpcError) setWorkerProfileError(rpcError.message);
    else if (!data || data.length === 0) setWorkerProfileError("This worker's profile could not be loaded.");
    else setWorkerProfile(data[0]);
    setWorkerProfileLoading(false);
  };

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    setError("");
    const [{ data, error: rpcError }, { data: myReviews }] = await Promise.all([
      supabase.rpc("get_my_requests_with_responses"),
      user
        ? supabase.from("service_reviews").select("request_id, rating, comment").eq("customer_id", user.id)
        : Promise.resolve({ data: [] }),
    ]);
    if (rpcError) setError(rpcError.message);
    else setRequests(data || []);
    if (myReviews) setReviewsGiven(Object.fromEntries(myReviews.map((r) => [r.request_id, r])));
    setLoading(false);
  }, [user?.id]);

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
    if (reviewsGiven[request.request_id]) return; // one review only
    const r = Number(rating[request.request_id]);
    if (!r || r < 1 || r > 5) { setError("Pick a rating from 1 to 5 stars."); return; }
    setSavingId(request.request_id); setError(""); setNotice("");
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    const comment = reviewText[request.request_id] || null;
    const { error: insertError } = await supabase.from("service_reviews").insert({
      request_id: request.request_id,
      customer_id: currentUser.id,
      worker_id: request.accepted_by,
      rating: r,
      comment,
    });
    if (insertError) { setError(insertError.message); setSavingId(null); return; }
    // Animate the form away, then show the submitted review in its place.
    setVanishingId(request.request_id);
    await new Promise((resolve) => setTimeout(resolve, 350));
    setReviewsGiven((c) => ({ ...c, [request.request_id]: { rating: r, comment } }));
    setVanishingId(null);
    setRating((c) => ({ ...c, [request.request_id]: 0 }));
    setReviewText((c) => ({ ...c, [request.request_id]: "" }));
    setNotice("Thanks — your review was saved.");
    setSavingId(null);
  };

  return (
    <div className="page container animate-in">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <div className="dashboard-heading">
        <div>
          <h1 className="page-title">My requests</h1>
          <p className="intro">Worker replies, prices and — once you accept someone — their phone number.</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className="hint">{live ? <><span className="live-dot" />Live</> : "○ Not live"}</span>
          <button className="btn btn-outline btn-small" onClick={() => void load()} disabled={loading}>Refresh</button>
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
      {loading && (<><SkeletonCard /><SkeletonCard /><SkeletonCard /></>)}
      {!loading && requests.length === 0 && (
        <div className="empty-state animate-in"><h2>No requests yet</h2><p>Send a request from the home page and worker replies will appear here.</p></div>
      )}
      {requests.length > 0 && <p className="hint">Hover over a card — or tap it — to expand it and see replies, actions and reviews.</p>}
      {(() => {
        const active = requests.filter((r) => r.status === "open" || r.status === "accepted");
        const done = requests.filter((r) => r.status === "completed" || r.status === "cancelled");
        const renderCard = (request, i) => {
          const accepted = (request.responses || []).find((r) => r.worker_id === request.accepted_by);
          const ratedReplies = (request.responses || []).filter((r) => r.avg_rating);
          const bestRating = ratedReplies.length > 1
            ? Math.max(...ratedReplies.map((r) => Number(r.avg_rating)))
            : null;
          const isDone = request.status === "completed" || request.status === "cancelled";
          // Request tracker: Sent -> Replies -> Accepted -> Work done -> Reviewed.
          const trackerSteps = [
            { label: "Sent", done: true },
            { label: "Replies", done: (request.responses || []).length > 0 },
            { label: "Accepted", done: request.status === "accepted" || request.status === "completed" || !!request.accepted_by },
            { label: "Work done", done: request.status === "completed" },
            { label: "Reviewed", done: !!reviewsGiven[request.request_id] },
          ];
          // Sort worker replies — arrival order by default.
          const sortedResponses = [...(request.responses || [])].sort((a, b) => {
            if (sortBy === "price") return (a.offer_price ?? Infinity) - (b.offer_price ?? Infinity);
            if (sortBy === "rating") return (Number(b.avg_rating) || 0) - (Number(a.avg_rating) || 0);
            if (sortBy === "jobs") return (Number(b.works_done) || 0) - (Number(a.works_done) || 0);
            if (sortBy === "distance") {
              const da = a.distance_km ?? distanceKm(request.latitude, request.longitude, a.latitude, a.longitude);
              const db = b.distance_km ?? distanceKm(request.latitude, request.longitude, b.latitude, b.longitude);
              if (da == null && db == null) return 0;
              if (da == null) return 1;
              if (db == null) return -1;
              return da - db;
            }
            return 0;
          });
          return (
            <article
              key={request.request_id}
              className={`request-card animate-in ${isDone ? "request-card--completed" : ""} ${expandedId === request.request_id ? "expanded" : ""}`}
              style={{ animationDelay: `${Math.min(i, 4) * 60}ms` }}
              onClick={() => setExpandedId(expandedId === request.request_id ? null : request.request_id)}
            >
              <div className="request-card-head">
                <h3>{request.service}</h3>
                <span className={`status-pill ${request.status}`}>{request.status}</span>
              </div>
              <p className="request-card-summary">{request.description}</p>
              <p className="hint request-card-meta">{request.area}, {request.city}{request.scheduled_date ? ` · ${formatDate(request.scheduled_date)}` : ""} · {request.urgency}</p>
              <p className="hint" style={{ margin: "6px 0 0" }}>
                {(request.responses || []).length} repl{(request.responses || []).length === 1 ? "y" : "ies"}
                {accepted ? ` · ${accepted.worker_name || "Worker"}` : ""}
                {request.status === "completed" && reviewsGiven[request.request_id] ? ` · ★ ${reviewsGiven[request.request_id].rating}` : ""}
              </p>
              <p className="expand-hint">{expandedId === request.request_id ? "Tap to collapse ↑" : "Hover / tap to expand ↓"}</p>
              <div className="request-card-details" onClick={(e) => e.stopPropagation()}>
                {accepted && request.status === "accepted" && (
                  <p className="success">Accepted by {accepted.worker_name || "your worker"}{accepted.worker_phone ? ` · 📞 ${accepted.worker_phone}` : ""}. Contact them to confirm a time.</p>
                )}
                {accepted && request.status === "accepted" && (
                  <p className="hint">Payment: pay after the work is done — cash or UPI, at the price you agreed with {accepted.worker_name || "your worker"}.</p>
                )}
                {request.status === "completed" && (
                  <p className="success"><span className="check-pop">✓</span> Work completed — thanks!</p>
                )}
                {request.status !== "cancelled" && (
                  <div className="tracker" aria-label="Request progress">
                    {trackerSteps.map((step, idx) => (
                      <div key={step.label} className={`tracker-step ${step.done ? "done" : ""}`}>
                        <span className="tracker-dot">{step.done ? "✓" : idx + 1}</span>
                        <span className="tracker-label">{step.label}</span>
                      </div>
                    ))}
                  </div>
                )}
                {request.status !== "cancelled" && request.latitude != null && request.longitude != null && (request.responses || []).some((r) => r.latitude != null) && (
                  <Suspense fallback={<p className="hint">Loading map…</p>}>
                    <MapView
                      location={{ latitude: request.latitude, longitude: request.longitude }}
                      pins={(request.responses || []).filter((r) => r.latitude != null).map((r) => ({ latitude: r.latitude, longitude: r.longitude, label: `${r.worker_name || "Worker"}${r.distance_km != null ? ` · ${r.distance_km} km away` : ""}` }))}
                    />
                  </Suspense>
                )}
                <div className="replies-head">
                  <h4 style={{ margin: 0 }}>Worker replies ({(request.responses || []).length})</h4>
                  {(request.responses || []).length > 1 && (
                    <label className="reply-sort">Sort
                      <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort worker replies">
                        <option value="arrival">Arrival order</option>
                        <option value="price">Price: low to high</option>
                        <option value="rating">Rating: high to low</option>
                        <option value="jobs">Most jobs done</option>
                        <option value="distance">Nearest first</option>
                      </select>
                    </label>
                  )}
                </div>
                {(request.responses || []).length === 0 && <p className="hint">No replies yet — workers in your city will see this request live.</p>}
                {sortedResponses.map((r) => (
                  <div key={r.worker_id} className={`reply-card animate-in ${r.status === "accepted" ? "reply-card--accepted" : ""}`}>
                    <div className="reply-head">
                      <button type="button" className="reply-profile-btn" onClick={() => void openWorkerProfile(r, request)} aria-label={`View ${r.worker_name || "worker"}'s profile`}>
                        <span className="reply-avatar" aria-hidden="true">{initials(r.worker_name)}</span>
                        <span className="reply-identity">
                          <strong>{r.worker_name || "Worker"} <span className="reply-view-profile">View profile ›</span></strong>
                          {bestRating !== null && Number(r.avg_rating) === bestRating && <span className="reply-best">★ Best rated</span>}
                          <span className="table-subtext">{r.experience ? `${r.experience} yrs experience` : ""}{r.starting_price ? ` · from ₹${r.starting_price}` : ""}</span>
                        </span>
                      </button>
                      {r.status === "counteroffer" && r.offer_price != null && (
                        <span className="reply-price">₹{r.offer_price}</span>
                      )}
                      {r.status === "accepted" && (
                        <span className="reply-price">{replyPrice(r) != null ? `₹${replyPrice(r)}` : "Accepted"}</span>
                      )}
                    </div>
                    <p className="hint" style={{ margin: "8px 0 0" }}>
                      {r.avg_rating
                        ? `★ ${r.avg_rating} · ${r.review_count} review${Number(r.review_count) === 1 ? "" : "s"} · ${Number(r.works_done || 0)} job${Number(r.works_done || 0) === 1 ? "" : "s"} done`
                        : Number(r.works_done || 0) > 0
                          ? `No reviews yet · ${r.works_done} job${Number(r.works_done || 1) === 1 ? "" : "s"} done`
                          : "No reviews yet · New worker"}
                      {formatDistance(r.distance_km ?? distanceKm(request.latitude, request.longitude, r.latitude, r.longitude)) ? ` · 📍 ${formatDistance(r.distance_km ?? distanceKm(request.latitude, request.longitude, r.latitude, r.longitude))}` : ""}
                    </p>
                    {r.message && <p style={{ margin: "8px 0 0" }}>{r.message}</p>}
                    {r.status === "rejected" && <p className="hint" style={{ margin: "8px 0 0" }}>Offer withdrawn.</p>}
                    {request.status === "open" && (r.status === "counteroffer" || r.status === "accepted") && (
                      <button className="btn btn-small" style={{ marginTop: 10 }} disabled={savingId === request.request_id} onClick={() => act(request.request_id, "accept_counteroffer", { p_request_id: request.request_id, p_worker_id: r.worker_id })}>{acceptLabel(r)}</button>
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
                {request.status === "completed" && accepted && reviewsGiven[request.request_id] && (
                  <div className="review-submitted" style={{ marginTop: 16 }}>
                    <p className="success"><span className="check-pop">✓</span> Review submitted — thanks!</p>
                    <p style={{ marginTop: 8 }}>
                      {"★".repeat(reviewsGiven[request.request_id].rating)}{"☆".repeat(5 - reviewsGiven[request.request_id].rating)}
                      <span className="table-subtext">Your review for {accepted.worker_name || "your worker"}</span>
                    </p>
                    {reviewsGiven[request.request_id].comment && <p>{reviewsGiven[request.request_id].comment}</p>}
                  </div>
                )}
                {request.status === "completed" && accepted && !reviewsGiven[request.request_id] && (
                  <div style={{ marginTop: 16 }} className={vanishingId === request.request_id ? "fade-out" : ""}>
                    <h4>Rate {accepted.worker_name || "your worker"}</h4>
                    <div style={{ display: "flex", gap: 6 }} onMouseLeave={() => setHoverRating((c) => ({ ...c, [request.request_id]: 0 }))}>
                      {[1, 2, 3, 4, 5].map((n) => {
                        const shown = hoverRating[request.request_id] || rating[request.request_id] || 0;
                        return (
                          <button key={n} type="button" className={`btn btn-small star-btn ${rating[request.request_id] === n ? "selected" : ""} ${n <= shown ? "" : "btn-outline"}`} onMouseEnter={() => setHoverRating((c) => ({ ...c, [request.request_id]: n }))} onClick={() => setRating((c) => ({ ...c, [request.request_id]: n }))}>{n}★</button>
                        );
                      })}
                    </div>
                    <textarea rows="2" placeholder="How was the work? (optional)" value={reviewText[request.request_id] || ""} onChange={(e) => setReviewText((c) => ({ ...c, [request.request_id]: e.target.value }))} style={{ width: "100%", marginTop: 8 }} />
                    <button className="btn btn-small" style={{ marginTop: 8 }} disabled={savingId === request.request_id} onClick={() => submitReview(request)}>Submit review</button>
                  </div>
                )}
              </div>
            </article>
          );
        };
        return (
          <>
            {active.length > 0 && (
              <>
                <h2 style={{ marginTop: 8 }}>Active requests</h2>
                <div className="requests-grid">{active.map(renderCard)}</div>
              </>
            )}
            {done.length > 0 && (
              <>
                <h2 style={{ marginTop: 28 }}>Completed &amp; cancelled</h2>
                <div className="requests-grid">{done.map(renderCard)}</div>
              </>
            )}
          </>
        );
      })()}
      {profileWorker && createPortal(
        <div className="modal-backdrop" onClick={() => setProfileWorker(null)}>
          <div className="modal modal--worker" role="dialog" aria-label={`Profile of ${profileWorker.reply.worker_name || "worker"}`} onClick={(e) => e.stopPropagation()}>
            <button className="back" style={{ alignSelf: "flex-end" }} onClick={() => setProfileWorker(null)} aria-label="Close profile">✕ Close</button>
            <div className="worker-modal-head">
              <span className="reply-avatar worker-modal-avatar" aria-hidden="true">{initials(profileWorker.reply.worker_name)}</span>
              <div>
                <h3 style={{ margin: 0 }}>{profileWorker.reply.worker_name || "Worker"}</h3>
                <p className="hint" style={{ margin: "4px 0 0" }}>
                  {profileWorker.reply.avg_rating
                    ? `★ ${profileWorker.reply.avg_rating} · ${profileWorker.reply.review_count} review${Number(profileWorker.reply.review_count) === 1 ? "" : "s"} · ${Number(profileWorker.reply.works_done || 0)} jobs done`
                    : "No reviews yet · New worker"}
                  {formatDistance(profileWorker.reply.distance_km ?? distanceKm(profileWorker.request.latitude, profileWorker.request.longitude, profileWorker.reply.latitude, profileWorker.reply.longitude)) ? ` · 📍 ${formatDistance(profileWorker.reply.distance_km ?? distanceKm(profileWorker.request.latitude, profileWorker.request.longitude, profileWorker.reply.latitude, profileWorker.reply.longitude))}` : ""}
                </p>
              </div>
            </div>
            {workerProfileLoading && (<><SkeletonCard /><SkeletonCard /></>)}
            {workerProfileError && <p className="form-error" role="alert">{workerProfileError}</p>}
            {workerProfile && (
              <>
                {(workerProfile.skills || []).length > 0 && (
                  <div className="skill-chips" aria-label="Skills">
                    {workerProfile.skills.map((s) => <span key={s} className="skill-chip">{s}</span>)}
                  </div>
                )}
                <dl className="worker-modal-facts">
                  {workerProfile.service_area && <div><dt>Service area</dt><dd>{workerProfile.service_area}</dd></div>}
                  {workerProfile.experience != null && <div><dt>Experience</dt><dd>{workerProfile.experience} yrs</dd></div>}
                  {workerProfile.availability && <div><dt>Availability</dt><dd>{workerProfile.availability}</dd></div>}
                  {workerProfile.starting_price != null && <div><dt>Starting price</dt><dd>₹{workerProfile.starting_price}</dd></div>}
                </dl>
                <div>
                  <h4 style={{ margin: "0 0 8px" }}>Their offer on this request</h4>
                  <p style={{ margin: 0 }}>
                    {replyPrice(profileWorker.reply) != null ? `₹${replyPrice(profileWorker.reply)}${profileWorker.reply.status === "accepted" ? " · starting price" : ""}` : profileWorker.reply.status === "accepted" ? "Accepted — no starting price set" : "No price quoted yet"}
                    {profileWorker.reply.message ? ` — ${profileWorker.reply.message}` : ""}
                  </p>
                  {profileWorker.request.status === "open" && (profileWorker.reply.status === "counteroffer" || profileWorker.reply.status === "accepted") && (
                    <button className="btn btn-small" style={{ marginTop: 10 }} disabled={savingId === profileWorker.request.request_id} onClick={() => { void act(profileWorker.request.request_id, "accept_counteroffer", { p_request_id: profileWorker.request.request_id, p_worker_id: profileWorker.reply.worker_id }).then(() => setProfileWorker(null)); }}>{acceptLabel(profileWorker.reply)}</button>
                  )}
                </div>
                <div>
                  <h4 style={{ margin: "0 0 8px" }}>Recent reviews ({Number(workerProfile.review_count || 0)})</h4>
                  {(workerProfile.reviews || []).length === 0 && <p className="hint">No reviews yet — this worker is new to Homigo.</p>}
                  {(workerProfile.reviews || []).map((rev, i) => (
                    <div key={`${rev.created_at}-${i}`} className="worker-review">
                      <p style={{ margin: 0 }}>{"★".repeat(Math.max(0, Math.min(5, Number(rev.rating) || 0)))}{"☆".repeat(5 - Math.max(0, Math.min(5, Number(rev.rating) || 0)))} <span className="table-subtext">{rev.customer_name || "Customer"}</span></p>
                      {rev.comment && <p style={{ margin: "4px 0 0" }}>{rev.comment}</p>}
                    </div>
                  ))}
                </div>
              </>
            )}
            <p className="hint" style={{ margin: 0 }}>Phone number is shared only after you accept this worker — same as on the reply card.</p>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function WorkerDashboard({ user, onEditProfile, onViewCompletedJobs }) {
  const [workerProfile, setWorkerProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [responses, setResponses] = useState({});
  const [offers, setOffers] = useState({});
  const [openOffer, setOpenOffer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [myReviews, setMyReviews] = useState([]);

  const loadRequests = useCallback(async () => {
    const { data: worker, error: workerError } = await supabase
      .from("worker_profiles")
      .select("service_area, approval_status, skills, experience, availability, starting_price, pricing, latitude, longitude")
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

    const [{ data: jobs, error: jobsError }, { data: ownResponses, error: responsesError }, { data: reviews }] = await Promise.all([
      supabase.from("service_requests").select("id, customer_id, service, description, area, city, urgency, scheduled_date, status, accepted_by, created_at, latitude, longitude")
        .order("created_at", { ascending: false }),
      supabase.from("worker_request_responses").select("request_id, status, offer_price, message")
        .eq("worker_id", user.id),
      supabase.from("service_reviews").select("rating").eq("worker_id", user.id),
    ]);
    if (jobsError || responsesError) {
      setError(jobsError?.message || responsesError?.message || "Could not load requests.");
    } else {
      // Nearest first by real distance; requests without coordinates
      // (old data) fall back to newest-first at the end.
      const sorted = [...(jobs || [])].sort((a, b) => {
        const da = distanceKm(worker?.latitude, worker?.longitude, a.latitude, a.longitude);
        const db = distanceKm(worker?.latitude, worker?.longitude, b.latitude, b.longitude);
        if (da == null && db == null) return 0;
        if (da == null) return 1;
        if (db == null) return -1;
        return da - db;
      });
      setRequests(sorted);
      setResponses(Object.fromEntries((ownResponses || []).map((response) => [response.request_id, response])));
      setMyReviews(reviews || []);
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
      const myPrice = workerProfile?.starting_price ?? workerProfile?.pricing;
      setNotice(status === "counteroffer" ? "Your counteroffer was sent." : status === "accepted" ? `Accepted at your starting price${myPrice ? ` (₹${myPrice})` : ""} — the customer will confirm.` : `Request ${status}.`);
      setOpenOffer(null);
      await loadRequests();
    }
    setSavingId(null);
  };

  const myJobs = requests.filter((r) => r.accepted_by === user.id);
  const acceptedJobs = myJobs.filter((r) => r.status === "accepted");
  // Latest completed first, at most 3 shown here — the rest live on
  // the Completed jobs page, reached from the "view all" tile.
  const completedJobs = [...myJobs.filter((r) => r.status === "completed")]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const latestCompleted = completedJobs.slice(0, 3);
  const jobCard = (job) => (
    <div key={job.id} className="request-card">
      <div className="request-card-head"><h3>{job.service}</h3><span className={`status-pill ${job.status}`}>{job.status}</span></div>
      <p className="request-card-summary">{job.description}</p>
      <p className="hint request-card-meta">{job.area}, {job.city}{job.scheduled_date ? ` · ${formatDate(job.scheduled_date)}` : ""} · {job.urgency}</p>
    </div>
  );
  // Live requests only: still open, taken by nobody, not cancelled.
  // Taken / completed / cancelled jobs live in My jobs / Completed jobs.
  const openRequests = requests.filter((r) => r.status === "open" && !r.accepted_by);
  const offersSent = Object.values(responses).filter((r) => r.status === "counteroffer").length;
  const avgRating = myReviews.length
    ? (myReviews.reduce((sum, r) => sum + Number(r.rating), 0) / myReviews.length).toFixed(1)
    : null;
  const price = workerProfile?.starting_price ?? workerProfile?.pricing;

  return (
    <div className="page container animate-in">
      <div className="dashboard-heading">
        <div>
          <h1 className="page-title">Service requests near you</h1>
          <p className="intro">Live requests matching your city and service area: {workerProfile?.service_area || "area not set"}</p>
        </div>
        <button className="btn btn-outline btn-small" onClick={() => { setLoading(true); void loadRequests(); }} disabled={loading}>Refresh</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
      {workerProfile && workerProfile.approval_status !== "approved" && (
        <p className="hint">Approval is skipped for now — you can accept and bargain on requests straight away.</p>
      )}
      {!loading && !workerProfile && (
        <div className="form-card" style={{ marginBottom: 20 }}>
          <h3>Your worker profile is missing</h3>
          <p>We could not find your worker details, so no requests can match you yet. Run <code>supabase-restore-deleted-profiles.sql</code> in Supabase, then refresh this page — or open your Profile and save your profession and service area.</p>
          <button className="btn btn-small" onClick={onEditProfile}>Open my profile</button>
        </div>
      )}
      {!loading && workerProfile && (!workerProfile.service_area || !(workerProfile.skills || []).length) && (
        <div className="form-card" style={{ marginBottom: 20 }}>
          <h3>Finish your profile to get jobs</h3>
          <p>Requests only reach you when your profession and service area are set — right now {(!workerProfile.skills || []).length ? "your service area is missing" : "your profession is missing"}. Customers in your city can't find you until then.</p>
          <button className="btn btn-small" onClick={onEditProfile}>Complete my profile</button>
        </div>
      )}
      <div className="grid grid-4" style={{ marginBottom: 20 }}>
        <div className="card"><h3>{openRequests.length}</h3><p>Open requests</p></div>
        <div className="card"><h3>{myJobs.filter((r) => r.status === "accepted").length}</h3><p>Jobs accepted</p></div>
        <div className="card"><h3>{myJobs.filter((r) => r.status === "completed").length}</h3><p>Jobs done</p></div>
        <div className="card"><h3>{avgRating ? `${avgRating}★` : "—"}</h3><p>{myReviews.length ? `Rating · ${myReviews.length} review${myReviews.length === 1 ? "" : "s"}` : "No reviews yet"}</p></div>
      </div>
      <div className="form-card" style={{ maxWidth: "none", marginBottom: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h3 style={{ marginTop: 0 }}>{(workerProfile?.skills || []).join(", ") || "Worker"}</h3>
            <p className="hint" style={{ margin: 0 }}>
              {workerProfile?.service_area || "Service area not set"}
              {workerProfile?.experience ? ` · ${workerProfile.experience} yrs experience` : ""}
              {price ? ` · from ₹${price}` : ""}
              {workerProfile?.availability ? ` · ${workerProfile.availability}` : ""}
              {` · ${offersSent} offer${offersSent === 1 ? "" : "s"} sent`}
            </p>
          </div>
          <button className="btn btn-small btn-outline" onClick={onEditProfile}>Edit profile</button>
        </div>
      </div>
      {myJobs.length > 0 && (
        <>
          <h2>My jobs</h2>
          {acceptedJobs.length > 0 ? (
            /* Ongoing job(s): no completed jobs here — just the job
               in progress, with its tracker. Completed jobs live on
               the Completed jobs page while a job is ongoing. */
            <div style={{ display: "grid", gap: 16, marginBottom: 20 }}>
              {acceptedJobs.map((job) => (
                <div key={job.id} className="request-card request-card--ongoing">
                  <div className="request-card-head"><h3>{job.service}</h3><span className="status-pill accepted">in progress</span></div>
                  <p className="request-card-summary">{job.description}</p>
                  <p className="hint request-card-meta">{job.area}, {job.city}{job.scheduled_date ? ` · ${formatDate(job.scheduled_date)}` : ""} · {job.urgency}</p>
                  <div className="tracker">
                    {["Accepted", "In progress", "Completed", "Reviewed"].map((label, i) => (
                      <div key={label} className={`tracker-step${i === 0 ? " done" : ""}${i === 1 ? " current" : ""}`}>
                        <span className="tracker-dot">{i === 0 ? "✓" : i + 1}</span>
                        <span className="tracker-label">{label}</span>
                      </div>
                    ))}
                  </div>
                  <p className="hint" style={{ marginTop: 12 }}>Work is in progress — once it&apos;s done, the customer marks the job complete and can leave you a review.</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="my-jobs-grid" style={{ marginBottom: 20 }}>
              {latestCompleted.map(jobCard)}
              {completedJobs.length > 0 && (
                <button type="button" className="view-all-tile" onClick={onViewCompletedJobs}>
                  <span className="view-all-arrow">→</span>
                  View all completed jobs
                  <small>{completedJobs.length} completed · tap to see every job</small>
                </button>
              )}
            </div>
          )}
        </>
      )}
      <h2>Open requests</h2>
      {!loading && openRequests.length === 0 && (
        <div className="empty-state">
          <h2>No live requests right now</h2>
          <p>New requests for your listed services in {workerProfile?.service_area || "your area"} will appear here live. Until then, here's how it works:</p>
          <ol style={{ listStyle: "decimal", paddingLeft: 20, marginTop: 12 }}>
            <li>A customer near you sends a request for your service.</li>
            <li>It shows up here — Accept it straight away, or Bargain with your price.</li>
            <li>Once accepted, you get the customer's phone number and confirm a time.</li>
          </ol>
          <p style={{ marginTop: 12 }}>Tip: requests only match the city in your service area, so keep it as "Area, City" — e.g. "Arera Colony, Bhopal".</p>
        </div>
      )}
      {loading && (<><SkeletonCard /><SkeletonCard /></>)}
      <div className="request-table-wrap">
        {openRequests.length > 0 && <table className="request-table">
          <thead><tr><th>Service</th><th>Customer request</th><th>Area / time</th><th>Response</th><th>Actions</th></tr></thead>
          {openRequests.map((request) => {
          const response = responses[request.id];
          const offer = offers[request.id] || { price: "", message: "" };
          return (
            <tbody key={request.id}>
              <tr>
                <td><strong>{request.service}</strong><span className="table-subtext">{request.urgency}</span></td>
                <td>{request.description}</td>
                <td>{request.area}, {request.city}<span className="table-subtext">{request.scheduled_date ? formatDate(request.scheduled_date) : "Flexible date"}</span>{formatDistance(distanceKm(workerProfile?.latitude, workerProfile?.longitude, request.latitude, request.longitude)) && <span className="table-subtext">📍 {formatDistance(distanceKm(workerProfile?.latitude, workerProfile?.longitude, request.latitude, request.longitude))}</span>}</td>
                <td>{response?.status === "counteroffer" ? `Offer sent · ₹${response.offer_price}` : response?.status === "accepted" ? ((response.offer_price ?? price) ? `Accepted · ₹${response.offer_price ?? price} — waiting for customer` : "Accepted — waiting for customer") : response?.status || "Awaiting response"}
                  {response?.message && <span className="table-subtext">{response.message}</span>}
                </td>
                <td><div className="request-actions">
                  <button className="btn btn-small" disabled={savingId === request.id} onClick={() => respond(request.id, "accepted")}>{price ? `Accept · ₹${price}` : "Accept"}</button>
                  <button className="btn btn-small btn-outline" disabled={savingId === request.id} onClick={() => setOpenOffer(openOffer === request.id ? null : request.id)}>Bargain</button>
                  <button className="btn btn-small btn-danger" disabled={savingId === request.id} onClick={() => respond(request.id, "rejected")}>Reject</button>
                </div></td>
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

/* ---------- Page: worker completed jobs ---------- */
/* All jobs this worker finished, as expandable cards like the
   customer's My Requests cards (hover or tap to expand). Reached
   from the "Completed jobs" button beside Profile in the header. */

function WorkerCompletedJobsPage({ user, onBack }) {
  const [jobs, setJobs] = useState([]);
  const [reviews, setReviews] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    let current = true;
    (async () => {
      setLoading(true); setError("");
      const [{ data, error: jobsError }, { data: myReviews, error: reviewsError }] = await Promise.all([
        supabase.from("service_requests")
          .select("id, service, description, area, city, urgency, scheduled_date, status, created_at")
          .eq("accepted_by", user.id).eq("status", "completed")
          .order("created_at", { ascending: false }),
        supabase.from("service_reviews").select("request_id, rating, comment").eq("worker_id", user.id),
      ]);
      if (!current) return;
      if (jobsError || reviewsError) setError(jobsError?.message || reviewsError?.message || "Could not load completed jobs.");
      else {
        setJobs(data || []);
        setReviews(Object.fromEntries((myReviews || []).map((r) => [r.request_id, r])));
      }
      setLoading(false);
    })();
    return () => { current = false; };
  }, [user.id]);

  const stars = (rating) => {
    const n = Math.max(0, Math.min(5, Number(rating) || 0));
    return "★".repeat(n) + "☆".repeat(5 - n);
  };

  return (
    <div className="page container animate-in">
      {onBack && <button className="back" onClick={onBack}>← Back to dashboard</button>}
      <h1 className="page-title">My completed jobs</h1>
      <p className="intro">Every job you finished, with the rating and review the customer left. Hover over a card — or tap it — to expand it.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading && (<><SkeletonCard /><SkeletonCard /></>)}
      {!loading && jobs.length === 0 && (
        <div className="empty-state">
          <h2>No completed jobs yet</h2>
          <p>Jobs you finish will show up here with their ratings. Accept a live request from your dashboard to get started.</p>
        </div>
      )}
      <div className="requests-grid">
        {jobs.map((job) => {
          const review = reviews[job.id];
          const expanded = expandedId === job.id;
          return (
            <div
              key={job.id}
              className={`request-card request-card--completed${expanded ? " expanded" : ""}`}
              onClick={() => setExpandedId(expanded ? null : job.id)}
            >
              <div className="request-card-head"><h3>{job.service}</h3><span className="status-pill completed">completed</span></div>
              <p className="request-card-summary">{job.description}</p>
              <p className="hint request-card-meta">{job.area}, {job.city}{job.scheduled_date ? ` · ${formatDate(job.scheduled_date)}` : ""} · {job.urgency}</p>
              <p className="hint request-card-meta">{review ? `${stars(review.rating)} · ${review.rating}/5` : "No review left yet"}</p>
              <div className="request-card-details" onClick={(e) => e.stopPropagation()}>
                <p className="hint" style={{ marginTop: 12 }}>Requested on {new Date(job.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
                {review ? (
                  <div className="review-submitted" style={{ marginTop: 10 }}>
                    <strong>{stars(review.rating)}</strong>
                    {review.comment && <p style={{ margin: "6px 0 0" }}>{review.comment}</p>}
                    {!review.comment && <p className="hint" style={{ margin: "6px 0 0" }}>Rated {review.rating}/5, no written review.</p>}
                  </div>
                ) : (
                  <p className="hint" style={{ marginTop: 10 }}>The customer has not left a rating for this job yet.</p>
                )}
              </div>
              <p className="expand-hint">{expanded ? "Tap to collapse ↑" : "Hover or tap to expand ↓"}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Page: profile ---------- */

function ProfilePage({ user, onBack, onSignOut }) {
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
  const [coords, setCoords] = useState(null);
  const [locating, setLocating] = useState(false);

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
      setCoords(s.latitude != null && s.longitude != null ? { latitude: s.latitude, longitude: s.longitude } : null);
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
      p_latitude: stats?.role === "worker" ? coords?.latitude ?? null : null,
      p_longitude: stats?.role === "worker" ? coords?.longitude ?? null : null,
    });
    if (rpcError) setError(rpcError.message);
    else { setNotice("Profile saved."); await load(); }
    setSaving(false);
  };

  if (loading) return <div className="page container"><SkeletonCard /><SkeletonCard /></div>;
  if (!stats) return <div className="page container"><p className="form-error" role="alert">{error || "Could not load your profile."}</p></div>;

  const isWorker = stats.role === "worker";
  // Save is only clickable after a real change. Compare against the
  // loaded values, using the same normalisation as load() for skill.
  const originalSkill = stats.skills && WORKER_OPTIONS.some((o) => o.name === stats.skills[0])
    ? stats.skills[0]
    : WORKER_OPTIONS[0].name;
  const isDirty =
    name !== (stats.full_name || "") ||
    phone !== (stats.phone || "") ||
    (isWorker && (
      skill !== originalSkill ||
      area !== (stats.area || "") ||
      availability !== (stats.availability || "Anytime") ||
      String(experience ?? "") !== String(stats.experience ?? "") ||
      String(pricing ?? "") !== String(stats.pricing ?? "") ||
      (coords?.latitude ?? null) !== (stats.latitude ?? null) ||
      (coords?.longitude ?? null) !== (stats.longitude ?? null)
    ));
  return (
    <div className="page container animate-in">
      {onBack && <button className="back" onClick={onBack}>← Back</button>}
      <h1 className="page-title">My profile</h1>
      <p className="intro">{user.email} · {isWorker ? "Worker" : "Customer"}{isWorker && stats.approval_status ? ` · ${stats.approval_status}` : ""}</p>

      {isWorker ? (
        <div className="grid grid-3" style={{ marginBottom: 20 }}>
          <div className="card"><h3>{stats.works_done}</h3><p>Works done</p></div>
          <div className="card"><h3>{stats.works_accepted}</h3><p>Jobs accepted</p></div>
          <div className="card"><h3>{stats.avg_rating ? `${stats.avg_rating}★` : "—"}</h3><p>Rating · {stats.review_count} review{stats.review_count === 1 ? "" : "s"}</p></div>
        </div>
      ) : (
        <div className="grid grid-2" style={{ marginBottom: 20 }}>
          <div className="card"><h3>{stats.requests_sent}</h3><p>Requests sent</p></div>
          <div className="card"><h3>{stats.requests_completed}</h3><p>Jobs completed</p></div>
        </div>
      )}

      <form className="form-card form-card--wide" onSubmit={save}>
        <h3>Edit profile</h3>
        <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Phone number<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required /></label>
        {isWorker && (
          <>
            <label>Profession / skill
              <select value={skill} onChange={(e) => setSkill(e.target.value)}>
                {WORKER_OPTIONS.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
              </select>
              <span className="hint">Choose one of the available professions — there is no custom option.</span>
            </label>
            <label>Area you work in<input value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Arera Colony, Bhopal" /></label>
            <button type="button" className="btn btn-small btn-outline" disabled={locating} onClick={async () => {
              setLocating(true); setError("");
              try { setCoords(await getCurrentLocation()); }
              catch (e) { setError(e.message); }
              finally { setLocating(false); }
            }}>{locating ? "Detecting location…" : coords ? "✓ Location saved — tap to update it" : "📍 Use my current location"}</button>
            <p className="hint">Jobs within 25 km of this location show up first for you.</p>
            <label>When can you work?<select value={availability} onChange={(e) => setAvailability(e.target.value)}>{["Anytime", "Weekdays", "Weekends", "Evenings only", "Part-time"].map((a) => <option key={a}>{a}</option>)}</select></label>
            <label>Years of experience<input type="number" min="0" value={experience} onChange={(e) => setExperience(e.target.value)} /></label>
            <label>Starting price (INR)<input type="number" min="0" value={pricing} onChange={(e) => setPricing(e.target.value)} placeholder="e.g. 500" /></label>
          </>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success" role="status">{notice}</p>}
        <button className="btn" disabled={!isDirty || saving}>{saving ? "Saving…" : "Save profile"}</button>
        {!isDirty && !saving && <p className="hint">No changes yet — edit something above to save.</p>}
      </form>

      {isWorker && (
        <div className="profile-reviews" style={{ marginTop: 24 }}>
          <h3>Reviews</h3>
          {(stats.reviews || []).length === 0 && <p className="hint">No reviews yet — they will appear here after you complete jobs.</p>}
          {(stats.reviews || []).map((r, i) => (
            <div key={i} className="form-card" style={{ marginTop: 12 }}>
              <strong>{"★".repeat(Math.max(0, Math.min(5, Number(r.rating) || 0)))}{"☆".repeat(5 - Math.max(0, Math.min(5, Number(r.rating) || 0)))}</strong>
              <span className="table-subtext">{r.customer_name || "Customer"}</span>
              {r.comment && <p>{r.comment}</p>}
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 32, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
        <button className="btn btn-danger" type="button" onClick={onSignOut}>Sign out</button>
        <p className="hint" style={{ marginTop: 8 }}>You will need to log in again to use {BRAND}.</p>
      </div>
    </div>
  );
}

/* ---------- App ---------- */

export default function App() {
  const [view, setView] = useState("home"); // home | authChoice | login | role | customerSignup | worker | myRequests | profile | completedJobs
  const [menuOpen, setMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem("local-services-theme") === "dark");
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  // Booking draft: filled in on the home page before logging in, then
  // restored in the customer request form after customer login/signup.
  // Saved to localStorage too, so a refresh during auth does not lose it.
  const [bookingDraft, setBookingDraft] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem("local-services-booking-draft") || "null"); } catch { return null; }
  });
  const [bookingAuth, setBookingAuth] = useState(false);

  const startBookingAuth = (draft) => {
    setBookingDraft(draft);
    window.localStorage.setItem("local-services-booking-draft", JSON.stringify(draft));
    setBookingAuth(true);
    setAuthError("");
    setView("authChoice");
  };
  const clearBookingDraft = () => {
    setBookingDraft(null);
    setBookingAuth(false);
    window.localStorage.removeItem("local-services-booking-draft");
  };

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

  // Split storage: everyone gets a profiles row (identity + role).
  // Workers ALSO get a worker_profiles row (skills, service area,
  // price). Customers get no worker_profiles row. The auth trigger
  // does the same at signup; this is the belt-and-braces copy for
  // accounts created while email confirmation was pending.
  const ensureProfile = async (user, details, role) => {
    const { error } = await supabase.from("profiles").upsert({
      id: user.id, full_name: details.name, phone: details.phone, role,
    }, { onConflict: "id" });
    if (error) throw error;
    if (role !== "worker") return;
    const price = details.pricing === "" || details.pricing == null ? null : Number(details.pricing);
    const { error: workerError } = await supabase.from("worker_profiles").upsert({
      id: user.id,
      skills: details.profession ? [details.profession] : [],
      experience: details.experience === "" || details.experience == null ? 0 : Number(details.experience),
      service_area: details.area || null,
      starting_price: price,
      pricing: price,
      availability: details.availability || null,
      latitude: details.latitude ?? null,
      longitude: details.longitude ?? null,
      approval_status: "pending",
    }, { onConflict: "id" });
    if (workerError) throw workerError;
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
        starting_price: details.pricing === "" ? null : Number(details.pricing),
        area: details.area || null, service_area: details.area || null, availability: details.availability || null,
        latitude: details.latitude ?? null, longitude: details.longitude ?? null,
      } },
    });
    if (error) throw error;
    if (!data.user) throw new Error("Account could not be created. Please try again.");
    if (data.session) {
      await ensureProfile(data.user, details, role);
      setSession(data.session);
      setBookingAuth(false);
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
      latitude: request.latitude ?? null,
      longitude: request.longitude ?? null,
    });
    if (error) throw error;
    setAuthError("");
    clearBookingDraft();
    setView("myRequests");
  };

  const handleLogin = async ({ email, password }) => {
    setAuthError("");
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const { data: savedProfile, error: profileError } = await supabase.from("profiles")
      .select("role").eq("id", data.user.id).maybeSingle();
    if (profileError) throw profileError;
    const role = savedProfile?.role || data.user.user_metadata?.role;
    if (!role) throw new Error("Your account has no customer or worker role. Contact support.");
    if (bookingAuth && role !== "customer") {
      await supabase.auth.signOut();
      setSession(null);
      throw new Error("This booking needs a customer account. Please log in with a customer account, or sign up as a customer.");
    }
    setBookingAuth(false);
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
            {session && profile?.role === "worker" && (
              <button className="btn btn-small" onClick={() => { setView(view === "completedJobs" ? "home" : "completedJobs"); setMenuOpen(false); }}>
                {view === "completedJobs" ? "Dashboard" : "✓ Completed jobs"}
              </button>
            )}
            {session && (
              <button className="btn btn-small btn-outline" onClick={() => { setView("profile"); setMenuOpen(false); }}>
                👤 Profile
              </button>
            )}
          </nav>
        </div>
      </header>

      {session && profileLoading && <div className="page container"><p className="hint">Loading your account…</p></div>}
      {session && !profileLoading && profile?.role === "worker" && view !== "profile" && view !== "completedJobs" && <WorkerDashboard user={session.user} onEditProfile={() => setView("profile")} onViewCompletedJobs={() => setView("completedJobs")} />}
      {session && !profileLoading && profile?.role === "worker" && view === "completedJobs" && (
        <WorkerCompletedJobsPage user={session.user} onBack={() => setView("home")} />
      )}
      {session && !profileLoading && !profile?.role && <div className="page container"><h1 className="page-title">Account role not found</h1><p className="intro">Your profile needs a customer or worker role before you can continue.</p></div>}
      {session && !profileLoading && profile?.role === "customer" && view === "myRequests" && (
        <CustomerRequestsPage user={session.user} onBack={() => setView("home")} />
      )}
      {session && !profileLoading && view === "profile" && (
        <ProfilePage user={session.user} onBack={() => setView("home")} onSignOut={async () => { await supabase.auth.signOut(); setSession(null); setView("home"); }} />
      )}

      {!session && view === "authChoice" && <AuthChoicePage
        customerOnly={bookingAuth}
        onBack={() => { setView("home"); setBookingAuth(false); }}
        onLogin={() => { setAuthError(""); setView("login"); }}
        onSignUp={() => { setAuthError(""); setView(bookingAuth ? "customerSignup" : "role"); }}
      />}
      {!session && view === "login" && <LoginPage
        onBack={() => setView("authChoice")}
        error={authError}
        customerOnly={bookingAuth}
        onSubmit={async (form) => {
          try { await handleLogin(form); }
          catch (error) { setAuthError(error.message || "Could not log in. Please try again."); }
        }}
      />}
      {!session && view === "role" && <RolePage onBack={() => setView("authChoice")} onPick={setView} />}
      {!session && view === "customerSignup" && <CustomerSignupPage
        onBack={() => setView(bookingAuth ? "authChoice" : "role")}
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
                <p className="hero-eyebrow"><span className="hero-eyebrow-dot" /> Trusted local pros, near you</p>
                <h1>Trusted local professionals, <span className="hero-accent">one tap away.</span></h1>
                <p className="lead">
                  A digital marketplace for discovering and hiring nearby service providers — electricians,
                  cleaners, carpenters, and more. Customers connect directly with independent professionals,
                  and workers choose when they work.
                </p>
                {!session && <div className="hero-actions">
                  <button className="btn" onClick={() => setView("authChoice")}>Get started</button>
                </div>}
                <div className="hero-trust">
                  <div className="trust-item"><strong>6</strong><span>service categories</span></div>
                  <div className="trust-item"><strong>25 km</strong><span>nearby matching</span></div>
                  <div className="trust-item"><strong>★ 5</strong><span>star reviews after every job</span></div>
                </div>
              </div>
              {!session && <BookingCard onRequireAuth={startBookingAuth} />}
            </div>
          </section>

          {session && profile?.role === "customer" && <CustomerPage
            title="Book a professional"
            initialDraft={bookingDraft}
            onSubmit={submitCustomerRequest}
          />}

          {/* Core services */}
          <Section id="services" title="Core Services" eyebrow="What we do">
            <div className="grid grid-3">
              {SERVICES.map((s) => <Card key={s.title} {...s} />)}
            </div>
            <p className="note">Plus: plumbing, appliance repair, landscaping, and more — all searchable in one app.</p>
          </Section>

          {/* Booking workflow */}
          <Section id="how" title="Booking Workflow" eyebrow="How it works"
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
          <Section id="pricing" title="Pricing & Urgency System" alt eyebrow="Fair pricing"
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
