import { endpoints } from './endpoints';
import { http } from './http';

export async function list() {
  const { locations } = await http.get(endpoints.locations());
  return locations.map((location) => ({ ...location, id: location._id ?? location.id }));
}
