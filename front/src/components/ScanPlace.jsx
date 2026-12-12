import '../style/ScanPlace.css';

// The college and the ceremony of the scanned ticket, large enough to read at the door.
export default function ScanPlace({ place }) {
  if (!place) return null;
  return (
    <div className="scan-place">
      <span className="scan-place-label">الكلية</span>
      <strong className="scan-place-college">{place.college || '—'}</strong>
      {place.ceremony && <span className="scan-place-ceremony">{place.ceremony}</span>}
    </div>
  );
}
