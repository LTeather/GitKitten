import { useState, type FormEvent } from 'react';
import { api } from '../api';
import type { CreatedRepository } from '../github';
import { errorMessage, type Mutation } from '../types';
import { repositoryName } from '../paths';
import { Modal } from './Modal';
import { suggestedName } from '../workflows';
import { Spinner } from './Spinner';

interface Props {
  root: string;
  branch: string;
  busy: boolean;
  onMutate: (request: Mutation) => Promise<boolean>;
  onPublished: (repository: CreatedRepository) => void;
  onClose: () => void;
}

/**
 * Like GitHub Desktop's Publish repository: create the repository on GitHub,
 * add it as origin and push the current branch.
 */
export function PublishRepositoryDialog({
  root,
  branch,
  busy,
  onMutate,
  onPublished,
  onClose,
}: Props) {
  const [name, setName] = useState(() => suggestedName(repositoryName(root)));
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[A-Za-z0-9._-]{1,100}$/.test(name) && !/^\.\.?$/.test(name);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setWorking(true);
    setError('');
    try {
      const created = await api.githubCreateRepository(name, description.trim(), isPrivate);
      // The repository exists now; Git errors from here are reported by onMutate.
      if (
        (await onMutate({ action: 'remote_add', value: 'origin', target: created.cloneUrl })) &&
        (await onMutate({ action: 'push', value: 'origin' }))
      ) {
        onPublished(created);
        onClose();
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Modal
      title="Publish repository"
      className="publish-dialog"
      initialFocus="input"
      onClose={onClose}
    >
      <form onSubmit={(event) => void submit(event)}>
        <div className="reword-fields">
          <label htmlFor="publish-name">Name</label>
          <input
            id="publish-name"
            required
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          {!valid && name && (
            <p role="alert">Use letters, numbers, dots, hyphens and underscores.</p>
          )}
          <label htmlFor="publish-description">Description</label>
          <input
            id="publish-description"
            autoComplete="off"
            maxLength={350}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <label className="publish-private">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(event) => setPrivate(event.target.checked)}
            />
            Keep this code private
          </label>
          <p>
            Creates {name || 'the repository'} on your GitHub account, adds it as origin and pushes{' '}
            {branch}.
          </p>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" disabled={working} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={working || busy || !valid}>
            {working && <Spinner />}
            {working ? 'Publishing…' : 'Publish repository'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
