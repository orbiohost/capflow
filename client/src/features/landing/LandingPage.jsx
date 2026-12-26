import { Hero } from './Hero';
import { Looks, Prices, Questions, SeeItWork, Steps } from './HomeSections';
import { FinalCta, Footer } from './sections';

/** numbers, voices: from numbers.js, counted on the server. aiEditor: it is open to everyone (lib/launch.js) */
export default function LandingPage({ numbers, voices, aiEditor = false }) {
  return (
    <div className="flex flex-col w-full overflow-x-clip font-apple">
      <Hero />
      <SeeItWork n={numbers} voices={voices} aiEditor={aiEditor} />
      <Looks n={numbers} />
      <Steps />
      <Prices />
      <Questions />
      <FinalCta short />
      <Footer />
    </div>
  );
}
