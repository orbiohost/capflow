import { Hero } from './Hero';
import {
  AiEditorFeature, AssistantsFeature, CaptionsFeature, Devices, EditorFeature, EffectsFeature, FeatureBar, HowItWorks, MadeFor, MoreTools, MotionFeature, VoiceFeature,
} from './FeatureSections';
import { Faq, FinalCta, Footer, Pricing } from './sections';
import { TemplateShowcase } from './TemplateShowcase';

/** numbers, voices: from numbers.js, counted on the server. aiEditor: it is open to everyone (lib/launch.js) */
export default function LandingPage({ numbers, voices, aiEditor = false }) {
  return (
    <div className="flex flex-col w-full overflow-x-clip font-apple">
      <Hero />
      <FeatureBar aiEditor={aiEditor} />
      {aiEditor && <AiEditorFeature />}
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
