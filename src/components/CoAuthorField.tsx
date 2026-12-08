import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { COPILOT, historyAuthors, otherPeople, parseCoAuthors, type CoAuthor } from '../coauthors';
import type { Commit } from '../types';
import { SuggestField, useGitHubPeople } from './SuggestField';

interface Props {
  value: string;
  onValue: (value: string) => void;
  disabled: boolean;
  /** The history on screen, whose authors are suggested first. */
  commits: Commit[];
  avatarFor: (author: { email: string }) => string | null;
  /** The signed-in account's picture, to leave the user out. */
  ownAvatar?: string | null;
  /** Whether the repository is on github.com, where Copilot has an account. */
  copilot: boolean;
}

/** Co-authors as `Name <email>`, suggested from the history and from GitHub. */
export function CoAuthorField({
  value,
  onValue,
  disabled,
  commits,
  avatarFor,
  ownAvatar,
  copilot,
}: Props) {
  // Nothing is looked up until the field is used.
  const [used, setUsed] = useState(false);
  const [ownEmail, setOwnEmail] = useState<string | null>(null);
  const github = useGitHubPeople(used);
  useEffect(() => {
    if (!used) return;
    let current = true;
    void api
      .identity()
      .then(({ email }) => current && setOwnEmail(email))
      .catch(() => current && setOwnEmail(''));
    return () => {
      current = false;
    };
  }, [used]);
  const people = useMemo(() => {
    if (ownEmail === null) return [];
    const withAvatar = (person: CoAuthor) => ({
      ...person,
      avatar: person.avatar ?? avatarFor(person),
    });
    const known = [...historyAuthors(commits), ...github, ...(copilot ? [COPILOT] : [])];
    return otherPeople(known.map(withAvatar), [{ email: ownEmail, avatar: ownAvatar }]);
  }, [ownEmail, commits, github, copilot, avatarFor, ownAvatar]);
  const choices = useMemo(() => {
    const added = parseCoAuthors(value).authors.map((author) => {
      const email = author.slice(author.lastIndexOf('<') + 1, -1);
      const person = people.find((person) => person.email.toLowerCase() === email.toLowerCase());
      return { email, avatar: person?.avatar };
    });
    return otherPeople(people, added);
  }, [people, value]);
  return (
    <SuggestField
      as="input"
      aria-label="Co-authors"
      placeholder="Name <email>, Name <email>"
      value={value}
      onValue={onValue}
      onFocus={() => setUsed(true)}
      people={choices}
      disabled={disabled}
    />
  );
}
