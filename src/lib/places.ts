/** Links to a place on a map, from the words an organiser typed for it. */

/** Google Maps' search for the place: the most used in Malaysia. */
export const googleMapsLink = (place: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
