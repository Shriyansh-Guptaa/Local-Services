import { useState } from "react";
import "./App.css";

const BRAND = "Local Services"; // change to your app's name

/* ---------- Content taken from the presentation ---------- */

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

const REVENUE = [
  { icon: "💼", title: "Booking commission", text: "Platform fee of 5–10% per completed job." },
  { icon: "💳", title: "Customer convenience fee", text: "Small service fee to cover payments and support." },
  { icon: "⭐", title: "Worker subscriptions", text: "Optional premium features: highlighted profile, priority leads." },
  { icon: "🏢", title: "Commercial accounts & featured listings", text: "Business clients and paid promotion slots for workers." },
];

const ROADMAP = [
  "City pilots and operational playbook",
  "Category expansion and worker supply scaling",
  "AI-driven matching to reduce response time",
  "Robust Android & iOS native apps",
  "Enterprise integrations and B2B partnerships",
];

const TEAM = [
  { icon: "🧭", role: "Product Lead", text: "Builds the user experience and platform roadmap." },
  { icon: "✅", role: "Operations", text: "Local onboarding, quality assurance, and worker verification." },
  { icon: "🤝", role: "Business & Partnerships", text: "Revenue strategy, commercial accounts, and growth partnerships." },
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

/* ---------- Booking demo (hero) ---------- */

function BookingCard() {
  const [service, setService] = useState("Electrical");
  const [urgency, setUrgency] = useState("normal");
  const [done, setDone] = useState(false);
  const chosen = URGENCY.find((u) => u.id === urgency);

  return (
    <div className="booking">
      <h3>Book a professional</h3>

      <label>
        Service
        <select value={service} onChange={(e) => { setService(e.target.value); setDone(false); }}>
          {["Electrical", "Cleaning", "Carpentry & Handyman", "Plumbing", "Appliance repair", "Landscaping"].map((s) => (
            <option key={s}>{s}</option>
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

      <label>
        Urgency
        <select value={urgency} onChange={(e) => { setUrgency(e.target.value); setDone(false); }}>
          {URGENCY.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </label>

      <p className="hint">{chosen.tag} · final price shown before confirmation</p>

      <button className="btn" onClick={() => setDone(true)}>Compare workers</button>
      {done && <p className="success">✅ Looking for verified {service.toLowerCase()} pros near you…</p>}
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

/* ---------- App ---------- */

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const links = [
    ["services", "Services"],
    ["how", "How it works"],
    ["pricing", "Pricing"],
    ["business", "Business"],
    ["roadmap", "Roadmap"],
    ["team", "Team"],
  ];

  return (
    <>
      {/* Header */}
      <header className="nav">
        <div className="container nav-inner">
          <a href="#top" className="logo">{BRAND}</a>
          <button className="menu-btn" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu">☰</button>
          <nav className={menuOpen ? "open" : ""}>
            {links.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>
            ))}
            <a href="#contact" className="btn btn-small" onClick={() => setMenuOpen(false)}>Get in touch</a>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <main id="top">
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
                <a href="#how" className="btn">See how it works</a>
                <a href="#contact" className="btn btn-outline">Partner with us</a>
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

        {/* Revenue */}
        <Section id="business" title="Business & Revenue Model">
          <div className="grid grid-4">
            {REVENUE.map((r) => <Card key={r.title} {...r} />)}
          </div>
        </Section>

        {/* Roadmap */}
        <Section id="roadmap" title="Roadmap & Future Scope" alt>
          <ol className="timeline">
            {ROADMAP.map((m, i) => (
              <li key={m}><span className="dot">{i + 1}</span>{m}</li>
            ))}
          </ol>
        </Section>

        {/* Team */}
        <Section id="team" title="Meet the Team"
          intro="We’re a focused founding team combining product, operations, and local services experience. Together we design digital experiences that connect neighbors with trusted electricians, cleaners, carpenters, and other skilled professionals.">
          <div className="grid grid-3">
            {TEAM.map((t) => <Card key={t.role} icon={t.icon} title={t.role} text={t.text} />)}
          </div>
        </Section>

        {/* Conclusion / Ask */}
        <section id="contact" className="section cta">
          <div className="container">
            <h2>Conclusion & Ask</h2>
            <p className="intro">
              We simplify access to trusted local services, create flexible earning opportunities, and deliver
              transparent pricing for both customers and workers. We’re seeking strategic partners and early
              investment to scale city pilots, accelerate product development, and grow worker supply.
            </p>
            <div className="grid grid-2">
              <Card title="Quick Ask" text="Seed funding to expand pilots and build AI matching." />
              <Card title="Partnerships" text="Join as launch cities, commercial customers, or worker networks." />
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container">© {new Date().getFullYear()} {BRAND}. All rights reserved.</div>
      </footer>
    </>
  );
}