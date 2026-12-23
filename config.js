window.JARVIS_CONFIG = {
  url: "https://opgpxgvyacsyjdrdcoev.supabase.co",
  key: "sb_publishable_K9Bwe2z2rRG5FBGeP9Q8YQ_-0aaoKhG",
  choreUrl: "https://dustdingo.github.io/erickson-chore-chart/",
  lat: 32.9185, lon: -80.0220, // Hanahan, SC 29410
  schools: { menuNote: "Marrington Middle and Howe Hall AIMS" },
  // School-morning timer: shown 6:15 to 7:35 on school days.
  morning: [
    { at: "06:30", label: "Wake up" },
    { at: "07:10", label: "Brush teeth" },
    { at: "07:20", label: "Leave", leave: true }
  ],
  trashDay: 4 // ISO weekday: Thursday morning pickup, reminder the evening before
};
