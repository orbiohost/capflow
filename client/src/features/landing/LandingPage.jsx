import { Hero } from './Hero';
import {
  AssistantsFeature, CaptionsFeature, Devices, EditorFeature, EffectsFeature, FeatureBar, HowItWorks, MadeFor, MoreTools, MotionFeature, VoiceFeature,
} from './FeatureSections';
import { Faq, FinalCta, Footer, Pricing } from './sections';
import { TemplateShowcase } from './TemplateShowcase';

/** numbers, voices: from numbers.js, counted on the server */
export default function LandingPage({ numbers, voices }) {
  return (
    <div className="flex flex-col w-full overflow-x-clip font-apple">
      <Hero />
      <FeatureBar />
      <CaptionsFeature n={numbers} />
      <TemplateShowcase />
      <EditorFeature />
      <VoiceFeature n={numbers} voices={voices} />
      <MotionFeature n={numbers} />
      <EffectsFeature n={numbers} />
      <AssistantsFeature />
      <MoreTools />
      <MadeFor />
      <HowItWorks />
      <Devices />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </div>
  );
}
