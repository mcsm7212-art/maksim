import NotHere from '@/components/NotHere';
import { titled } from '@/lib/i18n';

export const generateMetadata = titled('Service not found');

export default function ServiceNotFound() {
  return <NotHere h="This job is not in our list." why="Choose one from the list, or describe the job in your own words in the search." links={[['/services', 'All jobs'], ['/search', 'Find a pro']]} />;
}
