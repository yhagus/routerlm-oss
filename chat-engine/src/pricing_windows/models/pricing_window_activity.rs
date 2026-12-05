//! Whether a Pricing Window's prices apply at an instant, the counterpart of
//! `src/pricing-windows/models/pricing-window-activity.ts`, `validity-period.ts`
//! and `wall-clock.ts`. Ranges and validity are wall-clock times in the
//! window's time zone (`docs/chat-engine/snapshot-format.md`).

use jiff::Timestamp;
use jiff::tz::TimeZone;
use time::{Date, Month, OffsetDateTime, PrimitiveDateTime, Time, UtcOffset};

use crate::snapshot::models::snapshot::{PricingWindowRange, SnapshotPricingWindow};

const MINUTES_PER_HOUR: u32 = 60;
const ISO_WEEKDAYS_PER_WEEK: u8 = 7;

/// `doWindowPricesApplyAt`: within the validity period, and inside one of the
/// window's ranges. A window whose time zone or validity cannot be read
/// never applies.
pub(crate) fn do_window_prices_apply_at(
    window: &SnapshotPricingWindow,
    instant: OffsetDateTime,
) -> bool {
    let Ok(time_zone) = TimeZone::get(&window.time_zone) else {
        tracing::warn!(
            "Pricing Window \"{}\" names the unknown time zone {}",
            window.name,
            window.time_zone
        );
        return false;
    };
    is_within_validity_period(window, &time_zone, instant)
        && is_pricing_window_active_at(window, &time_zone, instant)
}

/// `isPricingWindowActiveAt`.
fn is_pricing_window_active_at(
    window: &SnapshotPricingWindow,
    time_zone: &TimeZone,
    instant: OffsetDateTime,
) -> bool {
    if !window.is_enabled {
        return false;
    }
    let Some(local) = wall_clock_at(instant, time_zone) else {
        return false;
    };
    let weekday = local.weekday().number_from_monday();
    let minute_of_day = u32::from(local.hour()) * MINUTES_PER_HOUR + u32::from(local.minute());
    window
        .ranges
        .iter()
        .any(|range| range_covers(range, weekday, minute_of_day))
}

/// `rangeCovers`: a range whose end is not after its start runs past
/// midnight into the next day.
fn range_covers(range: &PricingWindowRange, weekday: u8, minute_of_day: u32) -> bool {
    let (Some(start), Some(end)) = (minute_of_day_of(&range.start), minute_of_day_of(&range.end))
    else {
        return false;
    };
    if start < end {
        return range.weekdays.contains(&weekday) && minute_of_day >= start && minute_of_day < end;
    }
    let weekday_before = if weekday == 1 {
        ISO_WEEKDAYS_PER_WEEK
    } else {
        weekday - 1
    };
    let is_in_start_day_part = range.weekdays.contains(&weekday) && minute_of_day >= start;
    let is_in_next_day_part = range.weekdays.contains(&weekday_before) && minute_of_day < end;
    is_in_start_day_part || is_in_next_day_part
}

/// `isWithinValidityPeriod`.
fn is_within_validity_period(
    window: &SnapshotPricingWindow,
    time_zone: &TimeZone,
    instant: OffsetDateTime,
) -> bool {
    let bound = |wall_clock: &Option<String>| {
        wall_clock
            .as_deref()
            .map(|wall_clock| instant_of_wall_clock(wall_clock, time_zone))
    };
    let (start, end) = (bound(&window.valid_from), bound(&window.valid_until));
    let has_started = match start {
        None => true,
        Some(Some(start)) => instant >= start,
        Some(None) => return false,
    };
    let has_ended = match end {
        None => false,
        Some(Some(end)) => instant >= end,
        Some(None) => return false,
    };
    has_started && !has_ended
}

/// `minuteOfDayOf`: `HH:MM` as minutes since midnight.
fn minute_of_day_of(time: &str) -> Option<u32> {
    let (hours, minutes) = time.split_once(':')?;
    Some(hours.parse::<u32>().ok()? * MINUTES_PER_HOUR + minutes.parse::<u32>().ok()?)
}

/// `wallClockAt`: the instant on the time zone's wall clock.
fn wall_clock_at(instant: OffsetDateTime, time_zone: &TimeZone) -> Option<OffsetDateTime> {
    let offset = UtcOffset::from_whole_seconds(utc_offset_seconds_at(time_zone, instant)?).ok()?;
    Some(instant.to_offset(offset))
}

fn utc_offset_seconds_at(time_zone: &TimeZone, instant: OffsetDateTime) -> Option<i32> {
    let timestamp = Timestamp::from_second(instant.unix_timestamp()).ok()?;
    Some(time_zone.to_offset(timestamp).seconds())
}

/// `instantOfWallClock`: guesses with the offset at the wall clock read as
/// UTC, then corrects with the offset at that guess, as Nest does, so both
/// engines settle a time in a DST gap or overlap the same way.
fn instant_of_wall_clock(wall_clock: &str, time_zone: &TimeZone) -> Option<OffsetDateTime> {
    let wall_clock_as_utc = parse_wall_clock(wall_clock)?.assume_utc();
    let offset_at = |instant: OffsetDateTime| {
        utc_offset_seconds_at(time_zone, instant)
            .map(|seconds| time::Duration::seconds(i64::from(seconds)))
    };
    let first_guess = wall_clock_as_utc - offset_at(wall_clock_as_utc)?;
    Some(wall_clock_as_utc - offset_at(first_guess)?)
}

/// `parseWallClock`: `YYYY-MM-DDTHH:MM`, a real calendar date.
fn parse_wall_clock(text: &str) -> Option<PrimitiveDateTime> {
    let bytes = text.as_bytes();
    let is_shaped = bytes.len() == 16
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[10] == b'T'
        && bytes[13] == b':';
    if !is_shaped {
        return None;
    }
    let number = |range: std::ops::Range<usize>| -> Option<u16> {
        let digits = text.get(range)?;
        digits
            .bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| digits.parse().ok())?
    };
    let year = i32::from(number(0..4)?);
    let month = Month::try_from(u8::try_from(number(5..7)?).ok()?).ok()?;
    let day = u8::try_from(number(8..10)?).ok()?;
    let hour = u8::try_from(number(11..13)?).ok()?;
    let minute = u8::try_from(number(14..16)?).ok()?;
    let date = Date::from_calendar_date(year, month, day).ok()?;
    let time = Time::from_hms(hour, minute, 0).ok()?;
    Some(PrimitiveDateTime::new(date, time))
}
