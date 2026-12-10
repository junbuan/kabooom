/** Links to a place on a map, from the words an organiser typed for it. Each only searches the words: nothing is sent anywhere until the link is opened. */

/** Google Maps' search for the place: the most used in Malaysia. */
export const googleMapsLink = (place: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

/** Waze: opens the app (or its page) on the place, ready to start driving. */
export const wazeLink = (place: string): string => `https://waze.com/ul?q=${encodeURIComponent(place)}&navigate=yes`;

/** Apple Maps, for an iPhone or a Mac. */
export const appleMapsLink = (place: string): string => `https://maps.apple.com/?q=${encodeURIComponent(place)}`;
