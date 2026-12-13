import { useEffect, useState } from 'react';
import { applyStory, STORIES, type StoryId } from '../state/storyPresets';
import { currentShareUrl } from '../state/urlSync';
import { useFilterStore } from '../state/useFilterStore';
import { useSimulationStore } from '../state/useSimulationStore';

export function StoryBar() {
  const [active, setActive] = useState<StoryId | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const filters = useFilterStore.subscribe((s, p) => {
      if (s.datasetMode !== p.datasetMode || s.pcp !== p.pcp || s.box !== p.box || s.cell !== p.cell || s.gen !== p.gen || s.segment !== p.segment || s.pinnedId !== p.pinnedId) setActive(null);
    });
    const sim = useSimulationStore.subscribe((s, p) => { if (s.enabled !== p.enabled || s.inputs !== p.inputs) setActive(null); });
    return () => { filters(); sim(); };
  }, []);
  return <nav className="story-bar" aria-label="Guided stories">
    <span className="story-label">EXPLORE</span>
    <div className="story-tabs">{STORIES.map((story) => <button key={story.id} type="button" data-testid={`story-${story.id}`} aria-pressed={active === story.id} onClick={() => { void applyStory(story.id).then((applied) => { if (applied) setActive(story.id); }); }}>{story.label}</button>)}</div>
    <span className="story-caption">{STORIES.find((s) => s.id === active)?.caption ?? 'Choose a story to explore the data.'}</span>
    <button className="story-share" type="button" onClick={async () => { try { await navigator.clipboard.writeText(currentShareUrl()); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } }}>{copied ? 'Copied' : 'Share Link'}</button>
  </nav>;
}
