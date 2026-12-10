
import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";

export default function MapView({ location, pins = [] }) {
  const mapContainer = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const pinMarkersRef = useRef([]);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const accessToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
    if (!accessToken) return undefined;

    mapboxgl.accessToken = accessToken;
    const map = new mapboxgl.Map({
      container: mapContainer.current,
      style: "mapbox://styles/mapbox/streets-v12",
      center: [location.longitude, location.latitude],
      zoom: 14,
    });

    mapRef.current = map;
    map.addControl(new mapboxgl.NavigationControl());
    map.on("load", () => setMapLoaded(true));
    map.on("error", ({ error: mapError }) => {
      setError(mapError?.message || "Map preview failed to load.");
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [location.latitude, location.longitude]);

  // Worker pins (blue) alongside the green "you" pin.
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    pinMarkersRef.current.forEach((m) => m.remove());
    pinMarkersRef.current = pins
      .filter((p) => p.latitude != null && p.longitude != null)
      .map((p) => new mapboxgl.Marker({ color: p.color || "#4b45b2" })
        .setLngLat([p.longitude, p.latitude])
        .setPopup(new mapboxgl.Popup().setText(p.label || "Worker"))
        .addTo(mapRef.current));
    return () => { pinMarkersRef.current.forEach((m) => m.remove()); pinMarkersRef.current = []; };
  }, [mapLoaded, JSON.stringify(pins)]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;

    const point = [location.longitude, location.latitude];
    mapRef.current.flyTo({ center: point, zoom: 14 });
    if (markerRef.current) {
      markerRef.current.setLngLat(point);
    } else {
      markerRef.current = new mapboxgl.Marker({ color: "#16A34A" })
        .setLngLat(point)
        .setPopup(new mapboxgl.Popup().setText("Your current location"))
        .addTo(mapRef.current);
    }
  }, [location, mapLoaded]);

  return (
    <div style={{ width: "100%" }}>
      <p className="hint">Location detected. Review the map before sending your request.</p>
      {!import.meta.env.VITE_MAPBOX_ACCESS_TOKEN && (
        <p className="form-error" role="alert">Map preview is unavailable. Configure VITE_MAPBOX_ACCESS_TOKEN.</p>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div
        ref={mapContainer}
        style={{
          width: "100%",
          height: "280px",
          borderRadius: "12px",
        }}
      />
    </div>
  );
}
