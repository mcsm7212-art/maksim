import NotHere from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('City not found');

export default function CityNotFound() {
  return <NotHere h="There is no page for this city." why="City pages cover the San Francisco Bay Area. In the search you can type any California city or ZIP code." links={[['/search', 'Find a pro']]} />;
}
