'use client';

/*
 * A dummy of an app's own screen (its tabs, buttons, name, caption), to lay over a 9:16 preview so
 * you see what a post will look like. Drawn on the guides' 1080x1920 frame, and what it draws sits
 * in that guide's margins (@framity/shared/studio/guides): keep it there when changing either.
 */
import {
  Bookmark, Camera, ChevronLeft, Clapperboard, Download, Forward, Grid3x3, Heart, Home, MessageCircle, MoreHorizontal, MoreVertical,
  Music2, Play, PlaySquare, Plus, Repeat2, Search, Send, SquareUser, ThumbsDown, ThumbsUp, Upload, User, Users, X,
} from 'lucide-react';

const FILLED = { fill: 'currentColor' };

/** Icon centred on x, y. */
const Ico = ({ as: As, x, y, size = 76, ...rest }) => <As x={x - size / 2} y={y - size / 2} width={size} height={size} strokeWidth={2} {...rest} />;

const T = ({ size = 34, weight = 500, ...rest }) => <text fontSize={size} fontWeight={weight} {...rest} />;

/** Buttons down the right side: [icon, label, icon props]. */
const Rail = ({ x, y, step, size = 76, items }) => items.map(([as, label, props], i) => (
  <g key={i}>
    <Ico as={as} x={x} y={y + i * step} size={size} {...props} />
    {label && <T x={x} y={y + i * step + size / 2 + 32} size={28} weight={600} textAnchor="middle">{label}</T>}
  </g>
));

const Avatar = ({ x, y, r = 40, ring }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill="#8e8e93" stroke={ring ? '#fff' : 'none'} strokeWidth={4} />
    <circle cx={x} cy={y - r * 0.22} r={r * 0.32} fill="#e5e5ea" />
    <path d={`M${x - r * 0.56} ${y + r * 0.62}a${r * 0.56} ${r * 0.48} 0 0 1 ${r * 1.12} 0z`} fill="#e5e5ea" />
  </g>
);

/** The sound's cover at the foot of the rail. */
const Sound = ({ x, y, round }) => (
  <g>
    <rect x={x - 38} y={y - 38} width={76} height={76} rx={round ? 38 : 14} fill="#2c2c2e" stroke="#fff" strokeWidth={4} />
    <Ico as={Music2} x={x} y={y} size={38} />
  </g>
);

const Pill = ({ x, y, w, h = 60, label, solid, color = '#fff', ink = '#111' }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={solid ? color : 'none'} stroke={color} strokeWidth={3} />
    <T x={x + w / 2} y={y + h / 2 + 11} size={30} weight={600} textAnchor="middle" fill={solid ? ink : color}>{label}</T>
  </g>
);

const Nav = ({ items }) => (
  <g>
    <rect x={0} y={1790} width={1080} height={130} fill="#0b0b0c" />
    {items.map(([as, label, props], i) => {
      const x = 108 + i * 216;
      return (
        <g key={i} opacity={props?.on ? 1 : 0.7}>
          <Ico as={as} x={x} y={label ? 1834 : 1852} size={label ? 54 : 70} {...(props?.on && !props.line ? FILLED : null)} />
          {label && <T x={x} y={1894} size={24} textAnchor="middle">{label}</T>}
        </g>
      );
    })}
  </g>
);

const SoundLine = ({ x, y }) => (
  <g>
    <Ico as={Music2} x={x + 16} y={y - 11} size={32} />
    <T x={x + 44} y={y} size={30}>Original audio · yourname</T>
  </g>
);

function All() {
  return (
    <>
      <T x={540} y={120} size={42} weight={700} textAnchor="middle">For you</T>
      <rect x={510} y={142} width={60} height={6} rx={3} fill="#fff" />
      <Ico as={Search} x={984} y={106} size={64} />
      <Rail x={984} y={1010} step={148} items={[[Heart, '12K', FILLED], [MessageCircle, '348'], [Bookmark, 'Save'], [Send, 'Share']]} />
      <Sound x={984} y={1620} />
      <Avatar x={100} y={1560} />
      <T x={160} y={1572} size={38} weight={700}>yourname</T>
      <T x={60} y={1650}>Your caption goes here… more</T>
      <SoundLine x={60} y={1720} />
      <Nav items={[[Home, null, { on: true }], [Search], [Plus], [MessageCircle], [User]]} />
    </>
  );
}

function Reels() {
  return (
    <>
      <T x={60} y={130} size={56} weight={700}>Reels</T>
      <Ico as={Camera} x={984} y={110} size={72} />
      <Rail x={990} y={1300} step={118} size={68} items={[[Heart, '12K'], [MessageCircle, '348'], [Send, '96'], [MoreHorizontal]]} />
      <Sound x={990} y={1728} />
      <Avatar x={100} y={1575} />
      <T x={160} y={1587} size={36} weight={700}>yourname</T>
      <Pill x={345} y={1545} w={160} label="Follow" />
      <T x={60} y={1665}>Your caption goes here… more</T>
      <SoundLine x={60} y={1735} />
      <Nav items={[[Home], [Clapperboard, null, { on: true }], [Send], [Search], [User]]} />
    </>
  );
}

function Shorts() {
  return (
    <>
      <T x={60} y={130} size={56} weight={700}>Shorts</T>
      <Ico as={Search} x={870} y={110} size={68} />
      <Ico as={MoreVertical} x={990} y={110} size={68} />
      <Rail x={984} y={920} step={150} items={[[ThumbsUp, '12K', FILLED], [ThumbsDown, 'Dislike', FILLED], [MessageCircle, '348'], [Forward, 'Share'], [Repeat2, 'Remix']]} />
      <Sound x={984} y={1700} />
      <Avatar x={100} y={1600} />
      <T x={160} y={1612} size={36} weight={700}>@yourchannel</T>
      <Pill x={420} y={1570} w={210} label="Subscribe" solid />
      <T x={60} y={1715} size={38}>Your Shorts title goes here</T>
      <Nav items={[[Home, 'Home'], [PlaySquare, 'Shorts', { on: true, line: true }], [Plus], [Clapperboard, 'Subscriptions'], [User, 'You']]} />
    </>
  );
}

function TikTok() {
  return (
    <>
      <T x={420} y={110} size={40} weight={600} textAnchor="middle" opacity={0.75}>Following</T>
      <T x={650} y={110} size={40} weight={700} textAnchor="middle">For You</T>
      <rect x={620} y={128} width={60} height={6} rx={3} fill="#fff" />
      <Ico as={Search} x={1000} y={96} size={64} />
      <Avatar x={998} y={860} r={50} ring />
      <circle cx={998} cy={912} r={22} fill="#fe2c55" />
      <Ico as={Plus} x={998} y={912} size={32} strokeWidth={3} />
      <Rail x={998} y={1020} step={150} items={[[Heart, '12K', FILLED], [MessageCircle, '348', FILLED], [Bookmark, '1.2K', FILLED], [Forward, '96', FILLED]]} />
      <Sound x={998} y={1640} round />
      <T x={60} y={1610} size={38} weight={700}>yourname</T>
      <T x={60} y={1668}>Your caption goes here… more</T>
      <SoundLine x={60} y={1732} />
      <Nav items={[[Home, 'Home', { on: true }], [Users, 'Friends'], [Plus], [MessageCircle, 'Inbox'], [User, 'Profile']]} />
    </>
  );
}

function Facebook() {
  return (
    <>
      <Ico as={ChevronLeft} x={70} y={110} />
      <T x={130} y={128} size={52} weight={700}>Reels</T>
      <Ico as={Search} x={870} y={110} size={68} />
      <Ico as={User} x={990} y={110} size={68} />
      <Rail x={984} y={1320} step={140} items={[[ThumbsUp, '12K', FILLED], [MessageCircle, '348', FILLED], [Forward, '96', FILLED], [MoreHorizontal]]} />
      <Avatar x={100} y={1590} />
      <T x={160} y={1602} size={36} weight={700}>Your Page</T>
      <Pill x={350} y={1560} w={160} label="Follow" />
      <T x={60} y={1685}>Your caption goes here… See more</T>
      <SoundLine x={60} y={1755} />
      <rect x={60} y={1800} width={960} height={76} rx={38} fill="rgba(60,60,67,.75)" />
      <T x={100} y={1849} size={32} opacity={0.8}>Add a comment…</T>
    </>
  );
}

function Snapchat() {
  return (
    <>
      <rect x={24} y={22} width={510} height={6} rx={3} fill="#fff" />
      <rect x={546} y={22} width={510} height={6} rx={3} fill="#fff" opacity={0.4} />
      <Avatar x={84} y={92} r={38} />
      <T x={140} y={86} size={34} weight={700}>yourname</T>
      <T x={140} y={124} size={26} opacity={0.8}>2h ago</T>
      <Ico as={MoreVertical} x={920} y={90} size={58} />
      <Ico as={X} x={1015} y={90} size={62} />
      <T x={540} y={1670} textAnchor="middle">Your caption goes here</T>
      <rect x={0} y={1720} width={1080} height={200} fill="#0b0b0c" />
      <Ico as={Camera} x={80} y={1812} size={68} />
      <rect x={150} y={1768} width={650} height={88} rx={44} fill="#2c2c2e" />
      <T x={195} y={1823} opacity={0.75}>Send a chat</T>
      <Ico as={Heart} x={875} y={1812} size={68} />
      <Ico as={Forward} x={995} y={1812} size={68} />
    </>
  );
}

function Pinterest() {
  return (
    <>
      <Ico as={ChevronLeft} x={80} y={120} size={84} />
      <Ico as={MoreHorizontal} x={990} y={120} />
      <Rail x={982} y={1190} step={140} items={[[Heart, '1.2K'], [MessageCircle, '48'], [Upload, 'Share'], [Download]]} />
      <Avatar x={100} y={1480} />
      <T x={160} y={1492} size={36} weight={700}>yourname</T>
      <Pill x={345} y={1450} w={160} label="Follow" />
      <T x={60} y={1590} size={44} weight={700}>Your Pin title goes here</T>
      <T x={60} y={1650}>Your description goes here… more</T>
      <Pill x={60} y={1730} w={460} h={96} label="Visit site" solid color="#3a3a3c" ink="#fff" />
      <Pill x={560} y={1730} w={460} h={96} label="Save" solid color="#e60023" ink="#fff" />
    </>
  );
}

/** The post in the feed: the app cuts the video to 4:5 and puts its own rows above and below. */
function Feed45() {
  return (
    <>
      <path d="M0 0h1080v285H0zM0 1635h1080v285H0z" fill="#0b0b0c" fillOpacity={0.88} />
      <Avatar x={90} y={215} r={42} />
      <T x={152} y={210} size={36} weight={700}>yourname</T>
      <T x={152} y={250} size={28} opacity={0.8}>Original audio</T>
      <Ico as={MoreHorizontal} x={1000} y={215} size={64} />
      {[Heart, MessageCircle, Send].map((as, i) => <Ico key={i} as={as} x={80 + i * 105} y={1700} size={68} />)}
      <Ico as={Bookmark} x={1000} y={1700} size={68} />
      <T x={46} y={1795} weight={700}>1,234 likes</T>
      <T x={46} y={1848}><tspan fontWeight={700}>yourname</tspan> Your caption goes here… more</T>
    </>
  );
}

/** The cover on the profile: cut to 3:4, with the profile's tabs above and the next row below. */
function Grid34() {
  return (
    <>
      <path d="M0 0h1080v240H0zM0 1680h1080v240H0z" fill="#0b0b0c" fillOpacity={0.88} />
      {[Grid3x3, Clapperboard, SquareUser].map((as, i) => <Ico key={i} as={as} x={180 + i * 360} y={160} size={72} opacity={i ? 0.55 : 1} />)}
      <rect x={0} y={232} width={360} height={6} fill="#fff" />
      <Ico as={Play} x={70} y={1620} size={56} />
      <T x={110} y={1633} size={40} weight={700}>12K</T>
      {[0, 1, 2].map((i) => <rect key={i} x={i * 362} y={1692} width={356} height={228} fill="#3a3a3c" />)}
    </>
  );
}

const SCREENS = { all: All, reels: Reels, shorts: Shorts, tiktok: TikTok, facebook: Facebook, snapchat: Snapchat, pinterest: Pinterest, feed45: Feed45, grid34: Grid34 };

/** The dummy screen of a guide (its id). Fills its 9:16 parent and never takes the pointer. */
export function AppScreen({ id = 'all' }) {
  const Screen = SCREENS[id] || All;
  const crop = id === 'feed45' || id === 'grid34';
  return (
    <div aria-hidden="true" style={{
      position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', userSelect: 'none',
      // like the apps do, so white text reads on bright footage
      background: crop ? undefined : 'linear-gradient(rgba(0,0,0,.4), transparent 14%, transparent 68%, rgba(0,0,0,.55) 90%)',
    }}>
      <svg viewBox="0 0 1080 1920" preserveAspectRatio="none" width="100%" height="100%" fill="#fff" color="#fff"
        style={{ display: 'block', fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', filter: 'drop-shadow(0 0 1.5px rgba(0,0,0,.5))' }}>
        <Screen />
      </svg>
    </div>
  );
}
