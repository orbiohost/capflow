import { DeviceLab } from '@/features/lab/DeviceLab';

export const metadata = {
  title: 'Device check - CapFlow',
  description: 'What this device supports for editing and exporting video in the browser.',
  robots: { index: false },
};

export default function DeviceLabPage() {
  return <DeviceLab />;
}
