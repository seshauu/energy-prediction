export const timeSlots = () => {
  const slots = [];
  let hour = 7;
  let minute = 0;

  for (let i = 0; i < 96; i++) {
    const h = hour % 12 === 0 ? 12 : hour % 12;
    const ampm = hour < 12 || hour === 24 ? "AM" : "PM";
    slots.push(`${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`);

    minute += 15;
    if (minute === 60) {
      minute = 0;
      hour++;
      if (hour === 24) hour = 0;
    }
  }
  return slots;
};
