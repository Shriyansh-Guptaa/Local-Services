import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import "./App.css";

const BRAND = "Local Services"; // change to your app's name

/* ---------- Content ---------- */

const FEATURES = [
  { icon: "📅", title: "Flexible bookings", text: "Normal, scheduled, same-day, and emergency options." },
  { icon: "🛠️", title: "Worker control", text: "Set availability, accept quotes, and manage jobs." },
  { icon: "📍", title: "Local discovery", text: "Find verified professionals nearby fast." },
];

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

const ROADMAP = [
  "City pilots and operational playbook",
  "Category expansion and worker supply scaling",
  "AI-driven matching to reduce response time",
  "Robust Android & iOS native apps",
  "Enterprise integrations and B2B partnerships",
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

function ChoiceGrid({ selected, onSelect }) {
  return (
    <div className="choice-grid">
      {SERVICE_OPTIONS.map((o) => (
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

function BookingCard() {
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

      <button className="btn" disabled={!ready} onClick={() => setDone(true)}>Compare workers</button>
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

function RolePage({ onPick }) {
  return (
    <div className="page container">
      <h1 className="page-title">Welcome! How would you like to use {BRAND}?</h1>
      <p className="intro center">Choose one to continue.</p>

      <div className="role-grid">
        <button className="role-card" onClick={() => onPick("customer")}>
          <span className="role-icon">🙋</span>
          <h3>I need assistance</h3>
          <p>Find verified professionals near you for repairs, cleaning, and more.</p>
        </button>

        <button className="role-card" onClick={() => onPick("worker")}>
          <span className="role-icon">👷</span>
          <h3>I'm a worker</h3>
          <p>Join as a professional, set your own availability, and get jobs nearby.</p>
        </button>
      </div>
    </div>
  );
}

/* ---------- Page: customer ---------- */

function CustomerPage({ onBack }) {
  const [service, setService] = useState("");
  const [otherText, setOtherText] = useState("");
  const [problem, setProblem] = useState("");
  const [location, setLocation] = useState("");
  const [urgency, setUrgency] = useState("normal");
  const [date, setDate] = useState("");
  const [done, setDone] = useState(false);

  const serviceName = service === "Other" ? otherText.trim() : service;
  const ready = serviceName && problem.trim() && location.trim() && (urgency !== "scheduled" || date);

  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">What kind of assistance are you looking for?</h1>

      <ChoiceGrid selected={service} onSelect={(s) => { setService(s); setDone(false); }} />

      {service === "Other" && (
        <input
          className="text-input"
          type="text"
          placeholder="Tell us what kind of help you need"
          value={otherText}
          onChange={(e) => setOtherText(e.target.value)}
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
            Location
            <input type="text" value={location} onChange={(e) => { setLocation(e.target.value); setDone(false); }} placeholder="Enter your area" />
          </label>

          <UrgencyField
            urgency={urgency}
            setUrgency={setUrgency}
            date={date}
            setDate={setDate}
            onChange={() => setDone(false)}
          />

          <button className="btn" disabled={!ready} onClick={() => setDone(true)}>Find workers</button>

          {done && (
            <p className="success">
              ✅ Request received! We're finding verified {serviceName.toLowerCase()} professionals near {location}.
              {urgency === "scheduled" && ` Scheduled for ${formatDate(date)}.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Page: worker ---------- */

function WorkerPage({ onBack }) {
  const [profession, setProfession] = useState("");
  const [otherText, setOtherText] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("");
  const [availability, setAvailability] = useState("Anytime");
  const [done, setDone] = useState(false);

  const professionName = profession === "Other" ? otherText.trim() : profession;
  const ready = professionName && name.trim() && phone.trim() && area.trim();

  return (
    <div className="page container">
      <button className="back" onClick={onBack}>← Back</button>
      <h1 className="page-title">What is your profession?</h1>

      <ChoiceGrid selected={profession} onSelect={(p) => { setProfession(p); setDone(false); }} />

      {profession === "Other" && (
        <input
          className="text-input"
          type="text"
          placeholder="Enter your profession"
          value={otherText}
          onChange={(e) => setOtherText(e.target.value)}
        />
      )}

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

          <label>
            Area you work in
            <input type="text" value={area} onChange={(e) => { setArea(e.target.value); setDone(false); }} placeholder="e.g. Arera Colony, Bhopal" />
          </label>

          <label>
            When can you work?
            <select value={availability} onChange={(e) => setAvailability(e.target.value)}>
              {["Anytime", "Weekdays", "Weekends", "Evenings only", "Part-time"].map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>

          <button className="btn" disabled={!ready} onClick={() => setDone(true)}>Register as a worker</button>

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

/* ---------- App ---------- */

export default function App() {
  const [view, setView] = useState("home"); // home | role | customer | worker
  const [menuOpen, setMenuOpen] = useState(false);

  // Always start a new page at the top
  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  const links = [
    ["services", "Services"],
    ["how", "How it works"],
    ["pricing", "Pricing"],
    ["roadmap", "Roadmap"],
  ];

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
            {links.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={goTo(id)}>{label}</a>
            ))}
            <button className="btn btn-small" onClick={() => { setView("role"); setMenuOpen(false); }}>
              Get Started
            </button>
          </nav>
        </div>
      </header>

      {view === "role" && <RolePage onPick={setView} />}
      {view === "customer" && <CustomerPage onBack={() => setView("role")} />}
      {view === "worker" && <WorkerPage onBack={() => setView("role")} />}

      {view === "home" && (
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
                <div className="hero-actions">
                  <button className="btn" onClick={() => setView("role")}>Get started</button>
                  <a href="#how" className="btn btn-outline" onClick={goTo("how")}>See how it works</a>
                </div>
              </div>
              <BookingCard />
            </div>
          </section>

          {/* What we built */}
          <Section id="about" title="What We Built" alt
            intro="Our app is a digital marketplace for discovering and hiring nearby service providers. It supports flexible booking and lets workers choose when they work.">
            <div className="grid grid-3">
              {FEATURES.map((f) => <Card key={f.title} {...f} />)}
            </div>
          </Section>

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

          {/* Roadmap */}
          <Section id="roadmap" title="Roadmap & Future Scope">
            <ol className="timeline">
              {ROADMAP.map((m, i) => (
                <li key={m}><span className="dot">{i + 1}</span>{m}</li>
              ))}
            </ol>
          </Section>
        </main>
      )}

      <footer className="footer">
        <div className="container">© {new Date().getFullYear()} {BRAND}. All rights reserved.</div>
      </footer>
    </>
  );
}