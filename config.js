window.JARVIS_CONFIG = {
  url: "https://opgpxgvyacsyjdrdcoev.supabase.co",
  key: "sb_publishable_K9Bwe2z2rRG5FBGeP9Q8YQ_-0aaoKhG",
  choreUrl: "https://dustdingo.github.io/erickson-chore-chart/",
  lat: 32.9185, lon: -80.0220, // Hanahan, SC 29410
  schools: { menuNote: "Marrington Middle and Howe Hall AIMS" },
  // Morning mode on school days: one glanceable screen from 5:30 to 8:00.
  morningWindow: ["05:30", "08:00"],
  // The family to-do list (shared Reminders). Off for now: the screens stick to the schedule.
  showTodos: false,
  // Evening mode: getting ready for tomorrow, until the night clock takes over at 10.
  eveningWindow: ["19:00", "22:00"],
  // With a kitchen sensor: minutes the room is empty before the screen dims to the clock.
  emptyMinutes: 5,
  // School-morning steps (the timer at the top).
  morning: [
    { at: "06:30", label: "Wake up" },
    { at: "07:10", label: "Brush teeth" },
    { at: "07:20", label: "Leave", leave: true }
  ],
  trashDay: 4 // ISO weekday: Thursday morning pickup, reminder the evening before
};
