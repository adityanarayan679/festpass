// The five events. Keep ids, prices and capacities in sync with the `events` table in supabase-setup.sql.
window.FP_EVENTS = [
  { id: "evt-codesprint", title: "CodeSprint DSA Arena", category: "Coding", price: 100, capacity: 150, venue: "CS Lab 1 & 2", day: "Day 1", time: "10:00 AM",
    description: "Timed 3-hour algorithmic coding contest featuring dynamic programming, graph theory, and optimization rounds." },
  { id: "evt-webcraft", title: "WebCraft UI/UX Buildathon", category: "Design", price: 100, capacity: 120, venue: "Innovation Hall", day: "Day 1", time: "02:00 PM",
    description: "Design and ship a responsive web interface from scratch based on an on-the-spot problem statement." },
  { id: "evt-aijam", title: "AI & ML Model Jam", category: "AI/ML", price: 100, capacity: 140, venue: "Auditorium B", day: "Day 2", time: "10:30 AM",
    description: "Train, evaluate, and pitch a practical machine learning or LLM-powered prototype on a real dataset." },
  { id: "evt-ctf", title: "CyberShield CTF", category: "Security", price: 100, capacity: 100, venue: "Network Lab 3", day: "Day 2", time: "01:30 PM",
    description: "Jeopardy-style Capture The Flag covering web exploitation, cryptography, forensics, and reverse engineering." },
  { id: "evt-debugwars", title: "Debug Wars & System Quiz", category: "Coding", price: 100, capacity: 200, venue: "Main Seminar Hall", day: "Day 2", time: "04:00 PM",
    description: "Fast-paced bug-hunting rounds paired with rapid-fire questions on OS, DBMS, and web architecture." },
];
