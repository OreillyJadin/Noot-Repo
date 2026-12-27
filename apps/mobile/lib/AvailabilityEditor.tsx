// The half-hour weekly availability picker: a day strip, quick presets, the time chips
// for the selected day, and "copy to every weekday". Used by onboarding step 5 and Edit
// Availability so a tutor sets hours the same way in both (ERR-013). The screen owns the
// grid and the saving; this only edits it.
import React, { useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Ic, useTheme } from '@noot/ui';
import { AV_DAYS, WEEKDAYS, HOURS, HOUR_STEP, totalHours, availabilityHourLabel as hourLabel, type Day, type WeekGrid } from './weekGrid';

// Quick presets — a fast way to fill hours, not the only granularity on offer.
const PRESETS: { label: string; hours: number[] }[] = [
  { label: 'Morning', hours: [8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5] },
  { label: 'Afternoon', hours: [12, 12.5, 13, 13.5, 14, 14.5, 15, 15.5, 16, 16.5] },
  { label: 'Evening', hours: [17, 17.5, 18, 18.5, 19, 19.5, 20, 20.5, 21, 21.5, 22, 22.5] },
];

export function AvailabilityEditor({ value, onChange, initialDay = 'Mon' }: { value: WeekGrid; onChange: (next: WeekGrid) => void; initialDay?: Day }) {
  const t = useTheme();
  const [day, setDay] = useState<Day>(initialDay);

  const setDayHours = (d: Day, next: Set<number>) => onChange({ ...value, [d]: next });

  const toggleHour = (h: number) => {
    const next = new Set(value[day]);
    if (next.has(h)) next.delete(h);
    else next.add(h);
    setDayHours(day, next);
  };

  // A preset adds its hours, or clears them if they're already all on — so tapping it twice
  // undoes it rather than being a one-way action.
  const applyPreset = (hours: number[]) => {
    const next = new Set(value[day]);
    const allOn = hours.every((h) => next.has(h));
    hours.forEach((h) => (allOn ? next.delete(h) : next.add(h)));
    setDayHours(day, next);
  };

  const clearDay = () => setDayHours(day, new Set());

  const copyToWeekdays = () => {
    const next = { ...value };
    WEEKDAYS.forEach((d) => { next[d] = new Set(value[day]); });
    onChange(next);
  };

  const total = totalHours(value);
  const dayCount = value[day].size * HOUR_STEP;

  return (
    <>
      {/* day picker — each day shows how many hours it has open */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dayScroll}
        keyboardShouldPersistTaps="handled"
      >
        {AV_DAYS.map((d) => {
          const on = d === day;
          const n = value[d].size * HOUR_STEP;
          return (
            <Pressable
              key={d}
              onPress={() => setDay(d)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${d}, ${n} hour${n === 1 ? '' : 's'} open`}
              style={[
                styles.dayChip,
                { backgroundColor: on ? t.accent : t.surface, borderColor: on ? t.accent : t.border },
              ]}
            >
              <Text style={[styles.dayChipLabel, { color: on ? t.onAccent : t.text }]}>{d}</Text>
              <Text style={[styles.dayChipCount, { color: on ? t.onAccent : n ? t.accentText : t.text3 }]}>
                {n ? `${n}h` : '—'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.presetRow}>
        {PRESETS.map((p) => (
          <Pressable
            key={p.label}
            onPress={() => applyPreset(p.hours)}
            accessibilityRole="button"
            accessibilityLabel={`${p.label}, ${hourLabel(p.hours[0]!)} to ${hourLabel(p.hours[p.hours.length - 1]! + HOUR_STEP)}`}
            style={[styles.preset, { borderColor: t.borderStrong }]}
          >
            <Text style={[styles.presetLabel, { color: t.text2 }]}>{p.label}</Text>
            <Text style={[styles.presetRange, { color: t.text2 }]}>
              {hourLabel(p.hours[0]!)}–{hourLabel(p.hours[p.hours.length - 1]! + HOUR_STEP)}
            </Text>
          </Pressable>
        ))}
        <Pressable onPress={clearDay} style={[styles.preset, { borderColor: t.borderStrong }]}>
          <Text style={[styles.presetLabel, { color: t.text2 }]}>Clear</Text>
        </Pressable>
      </View>

      <View style={styles.hourWrap}>
        {HOURS.map((h) => {
          const sel = value[day].has(h);
          return (
            <Pressable
              key={h}
              onPress={() => toggleHour(h)}
              accessibilityRole="button"
              aria-selected={sel}
              accessibilityLabel={`${hourLabel(h)} to ${hourLabel(h + HOUR_STEP)} on ${day}`}
              style={[
                styles.hour,
                { backgroundColor: sel ? t.accent : t.surface, borderColor: sel ? t.accent : t.border },
              ]}
            >
              <Text style={[styles.hourLabel, { color: sel ? t.onAccent : t.text2 }]}>{hourLabel(h)}</Text>
              <Text style={[styles.hourEnd, { color: sel ? t.onAccent : t.text2 }]}>to {hourLabel(h + HOUR_STEP)}</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable onPress={copyToWeekdays} style={[styles.copyBtn, { borderColor: t.accentBorder }]}>
        <Ic name="repeat" size={15} color={t.accent} strokeWidth={1.9} />
        <Text style={[styles.copyLabel, { color: t.accentText }]}>Copy {day} to every weekday</Text>
      </Pressable>

      <View style={styles.footNote}>
        <View style={{ marginTop: 1 }}>
          <Ic name="clock" size={14} color={t.accent} strokeWidth={1.8} />
        </View>
        <Text style={[styles.footNoteText, { color: t.text3 }]}>
          {dayCount} hour{dayCount === 1 ? '' : 's'} on {day} · {total} hour
          {total === 1 ? '' : 's'} open each week. You&apos;ll only ever get requests inside these hours.
        </Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  dayScroll: { gap: 6, paddingVertical: 2, paddingRight: 4 },
  dayChip: { minWidth: 52, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5 },
  dayChipLabel: { fontSize: 13, fontWeight: '700' },
  dayChipCount: { fontSize: 10.5, fontWeight: '600', marginTop: 1 },
  presetRow: { flexDirection: 'row', gap: 6 },
  preset: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  presetLabel: { fontSize: 12, fontWeight: '600' },
  presetRange: { fontSize: 11, textAlign: 'center', marginTop: 2 },
  hourWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hour: { width: '23.2%', paddingVertical: 10, borderRadius: 11, alignItems: 'center', borderWidth: 1.5 },
  hourLabel: { fontSize: 12.5, fontWeight: '600' },
  hourEnd: { fontSize: 11, marginTop: 2 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5 },
  copyLabel: { fontSize: 13, fontWeight: '600' },
  footNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 2, paddingHorizontal: 2 },
  footNoteText: { flex: 1, fontSize: 12, lineHeight: 17.4 },
});
