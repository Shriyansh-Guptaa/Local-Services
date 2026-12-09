export function getCurrentLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Location services are not supported by this browser."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
      }),
      (error) => {
        const messages = {
          1: "Location access was denied. Allow location access in your browser’s site settings, then retry.",
          2: "Your location could not be determined. Check your device’s location services and retry.",
          3: "The location request timed out. Please try again.",
        };
        reject(new Error(messages[error.code] || "Could not access your location. Please try again."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export async function getCityForCoordinates({ latitude, longitude }) {
  const accessToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
  if (!accessToken) {
    throw new Error("City lookup is unavailable. Configure VITE_MAPBOX_ACCESS_TOKEN and retry.");
  }

  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    types: "place,locality",
    access_token: accessToken,
  });
  const response = await fetch(`https://api.mapbox.com/search/geocode/v6/reverse?${params}`);
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.message || "Mapbox could not determine your city. Please try again.");
  }

  const context = result.features?.[0]?.properties?.context;
  const city = context?.place?.name || context?.locality?.name;
  if (!city) {
    throw new Error("We couldn’t identify a city for your location. Please try again somewhere with a clearer GPS signal.");
  }

  return city;
}
