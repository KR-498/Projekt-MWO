import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

function parseTimeToTodayDate(timeStr) {
    const [hours, minutes] = String(timeStr).split(':').map(Number);
    const d = new Date();
    d.setHours(hours, minutes, 0, 0);
    return d;
}

export default function OpeningStatusBadge() {
    const { t } = useTranslation();
    const [hoursData, setHoursData] = useState(null);
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const fetchTodayHours = () => {
            const todayStr = new Date().toLocaleDateString('en-CA');
            fetch(`http://localhost:4000/api/kitchen-hours?date=${todayStr}`)
                .then((res) => res.json())
                .then((data) => setHoursData(data))
                .catch(() => setHoursData(null));
        };

        fetchTodayHours();
        window.addEventListener('opening-hours-updated', fetchTodayHours);
        return () => window.removeEventListener('opening-hours-updated', fetchTodayHours);
    }, []);

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(timer);
    }, []);

    if (!hoursData) return null;

    const formatDuration = (diffMs) => {
        const totalMins = Math.max(0, Math.floor(diffMs / 60000));
        const h = Math.floor(totalMins / 60);
        const m = totalMins % 60;
        if (h === 0) return t('openingStatus.minutesShort', { m });
        if (m === 0) return t('openingStatus.hoursShort', { h });
        return `${t('openingStatus.hoursShort', { h })} ${t('openingStatus.minutesShort', { m })}`;
    };

    let statusType = 'closed';
    let label = t('openingStatus.closedNow');

    if (!hoursData.isClosed && hoursData.open && hoursData.close) {
        const openDate = parseTimeToTodayDate(hoursData.open);
        const closeDate = parseTimeToTodayDate(hoursData.close);

        if (now < openDate) {
            statusType = 'soon';
            label = t('openingStatus.opensAt', {
                time: hoursData.open,
                duration: formatDuration(openDate - now),
            });
        } else if (now >= openDate && now < closeDate) {
            statusType = 'open';
            label = t('openingStatus.openUntil', {
                duration: formatDuration(closeDate - now),
                lastOrder: hoursData.lastOrder,
            });
        } else {
            statusType = 'closed';
            label = t('openingStatus.closedToday', {
                time: hoursData.close,
            });
        }
    }

    return (
        <div className="opening-status-bar">
            <div className={`opening-status-pill is-${statusType}`}>
                <span className="opening-status-pill__dot" />
                <span>{label}</span>
            </div>
        </div>
    );
}
