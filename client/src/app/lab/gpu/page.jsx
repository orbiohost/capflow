import { GpuParityLab } from '@/features/lab/GpuParityLab';

export const metadata = {
  title: 'GPU parity - Framity',
  description: 'Compares the WebGL and WebGPU effect engines on this device.',
  robots: { index: false },
};

export default function GpuParityPage() {
  return <GpuParityLab />;
}
