import { Calendar, dateFnsLocalizer } from "react-big-calendar";
import {
    format,
    parse,
    startOfWeek,
    getDay,
} from "date-fns";
import { enUS } from "date-fns/locale";
import { Loader2 } from "lucide-react";

import "react-big-calendar/lib/css/react-big-calendar.css";

import CalendarEvent from "./CalendarEvent";
import type { CalendarEvent as SharedCalendarEvent } from "../../types/calendar";
import { anchorFromEvent, toCalendarSlot, type AnchorRect, type CalendarSlot } from "./calendarAnchor";

const locales = {
    "en-US": enUS,
};

const localizer = dateFnsLocalizer({
    format,
    parse,
    startOfWeek,
    getDay,
    locales,
});

interface Props {
    currentDate: Date;
    events: SharedCalendarEvent[];
    loading?: boolean;
    onNavigate?: (date: Date) => void;
    onView?: (view: "day") => void;
    onSelectEvent?: (event: SharedCalendarEvent, anchor: AnchorRect) => void;
    onSelectSlot?: (slot: CalendarSlot) => void;
}

export default function DayView({
    currentDate,
    events,
    loading = false,
    onNavigate,
    onView,
    onSelectEvent,
    onSelectSlot,
}: Props) {
    if (loading) {
        return (
            <div className="flex h-full items-center justify-center gap-3 text-gray-500">
                <Loader2 size={24} className="animate-spin text-blue-600" />
                <span>Loading calendar...</span>
            </div>
        );
    }

    return (
        <div className="h-full p-2">
            <Calendar
                localizer={localizer}
                events={events}
                view="day"
                date={currentDate}
                defaultView="day"
                toolbar={false}
                onNavigate={onNavigate}
                onView={onView}
                selectable
                popup
                step={30}
                timeslots={2}
                min={new Date(1970, 1, 1, 0, 0)}
                max={new Date(1970, 1, 1, 23, 59)}
                scrollToTime={new Date()}
                startAccessor="start"
                endAccessor="end"
                titleAccessor="title"
                style={{
                    height: "100%",
                }}
                onSelectEvent={(event: any, e: any) =>
                    onSelectEvent?.(event as SharedCalendarEvent, anchorFromEvent(e))
                }
                onSelectSlot={(slot: any) => onSelectSlot?.(toCalendarSlot(slot))}
                components={{
                    event: ({ event }) => (
                        <CalendarEvent
                            event={event}
                        />
                    ),
                }}
                className="rbc-custom"
            />
        </div>
    );
}