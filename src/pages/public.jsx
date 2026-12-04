import { Trans, useLingui } from '@lingui/react/macro';
import { MenuDivider, MenuItem } from '@szhsin/react-menu';
import { useRef, useState } from 'preact/hooks';
import { useParams } from 'react-router-dom';
import { useSnapshot } from 'valtio';

import Icon from '../components/icon';
import Menu2 from '../components/menu2';
import Timeline from '../components/timeline';
import { api } from '../utils/api';
import { filteredItems } from '../utils/filters';
import states, { saveStatus } from '../utils/states';
import store from '../utils/store';
import supports from '../utils/supports';
import { checkTimelineAccess } from '../utils/timeline-access';
import useTitle from '../utils/useTitle';

const LIMIT = 20;

function Public({ variant = 'federated', columnMode, ...props }) {
  const { t } = useLingui();
  const snapStates = useSnapshot(states);
  const isLocal = variant === 'local';
  const params = columnMode ? {} : useParams();
  const { masto, authenticated, instance } = api({
    instance: props?.instance || params.instance,
  });
  const { masto: currentMasto, instance: currentInstance } = api();
  const title = {
    local: t`Local timeline (${instance})`,
    bubble: t`Bubble timeline (${instance})`,
    federated: t`Federated timeline (${instance})`,
  }[variant];

  const path = {
    local: `/:instance?/p/l`,
    bubble: `/:instance?/p/b`,
    federated: `/:instance?/p`,
  }[variant];
  useTitle(title, path);
  // const navigate = useNavigate();
  const latestItem = useRef();

  // TODO: this switches depending on our current instance, and not the instance we're viewing
  let endpoint;
  if (supports('@akkoma/bubble-timeline') && variant === 'bubble') {
    endpoint = masto.v1.timelines.bubble;
  } else {
    endpoint = masto.v1.timelines.public;
  }

  const publicIterator = useRef();
  if (publicIterator.endpoint && publicIterator.endpoint != endpoint) {
    publicIterator.current = undefined;
  }
  publicIterator.endpoint = endpoint;

  // Timeline access: public, authenticated, disabled
  const [timelineAccess, setTimelineAccess] = useState(null);
  const isDisabled = timelineAccess === 'disabled';
  const requiresAuth = timelineAccess === 'authenticated';
  const isPrivate = requiresAuth && !authenticated;

  async function fetchPublic(firstLoad) {
    if (firstLoad || !publicIterator.current) {
      // TODO: same as above for Pixelfed here
      const access = await checkTimelineAccess({
        feed: 'liveFeeds',
        feedType: variant,
        instance,
      });
      setTimelineAccess(access);
      if (
        access === 'disabled' ||
        (access === 'authenticated' && !authenticated)
      ) {
        return {
          done: true,
          value: [],
        };
      }

      const opts = {
        limit: LIMIT,
        local: variant === 'local' || undefined,
        bubble: variant === 'bubble' || undefined,
        remote:
          (variant === 'federated' && supports('@pixelfed/global-feed')) ||
          undefined,
      };

      publicIterator.current = endpoint.list(opts).values();
    }
    const results = await publicIterator.current.next();
    let { value } = results;
    if (value?.length) {
      if (firstLoad) {
        latestItem.current = value[0].id;
      }

      // value = filteredItems(value, 'public');
      value.forEach((item) => {
        saveStatus(item, instance);
      });
    }
    return {
      ...results,
      value,
    };
  }

  async function checkForUpdates() {
    if (isDisabled || isPrivate) return false;
    try {
      const results = await endpoint
        .list({
          limit: 1,
          local: variant === 'local',
          since_id: latestItem.current,
        })
        .values()
        .next();
      let { value } = results;
      const valueContainsLatestItem = value[0]?.id === latestItem.current; // since_id might not be supported
      if (value?.length && !valueContainsLatestItem) {
        value = filteredItems(value, 'public');
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  const headerText = {
    local: t`Local timeline`,
    bubble: t`Bubble timeline`,
    federated: t`Federated timeline`,
  }[variant];

  return (
    <Timeline
      key={instance + variant}
      title={title}
      titleComponent={
        <h1 class="header-double-lines">
          <b>{headerText}</b>
          <div>{instance}</div>
        </h1>
      }
      id="public"
      instance={instance}
      emptyText={
        isDisabled
          ? t`This timeline is disabled on this server.`
          : isPrivate
            ? t`Login required to see posts from this server.`
            : t`No one has posted anything yet.`
      }
      errorText={t`Unable to load posts`}
      fetchItems={fetchPublic}
      checkForUpdates={checkForUpdates}
      useItemID
      headerStart={<></>}
      boostsCarousel={snapStates.settings.boostsCarousel}
      // allowFilters
      filterContext="public"
      headerEnd={
        <Menu2
          portal
          // setDownOverflow
          overflow="auto"
          viewScroll="close"
          position="anchor"
          menuButton={
            <button type="button" class="plain4">
              <Icon icon="more" size="l" alt={t`More`} />
            </button>
          }
        >
          {variant !== 'local' && (
            <MenuItem href={`/#/${instance}/p/l`}>
              <Icon icon="building" />{' '}
              <span>
                <Trans>Switch to Local</Trans>
              </span>
            </MenuItem>
          )}
          {variant !== 'bubble' && (
            <MenuItem href={`/#/${instance}/p/b`}>
              <Icon icon="star" />{' '}
              <span>
                <Trans>Switch to Bubble</Trans>
              </span>
            </MenuItem>
          )}
          {variant !== 'federated' && (
            <MenuItem href={`/#/${instance}/p`}>
              <Icon icon="earth" />{' '}
              <span>
                <Trans>Switch to Federated</Trans>
              </span>
            </MenuItem>
          )}
          <MenuDivider />
          <MenuItem
            onClick={() => {
              let newInstance = prompt(
                t`Enter a new server e.g. "mastodon.social"`,
              );
              if (!/\./.test(newInstance)) {
                if (newInstance) alert(t`Invalid server`);
                return;
              }
              if (newInstance) {
                newInstance = newInstance.toLowerCase().trim();
                // navigate(isLocal ? `/${newInstance}/p/l` : `/${newInstance}/p`);
                location.hash = {
                  local: `/${newInstance}/p/l`,
                  bubble: `/${newInstance}/p/b`,
                  federated: `/${newInstance}/p`,
                }[variant];
              }
            }}
          >
            <Icon icon="bus" />{' '}
            <span>
              <Trans>Go to another server…</Trans>
            </span>
          </MenuItem>
          {currentInstance !== instance && (
            <MenuItem
              onClick={() => {
                location.hash = isLocal
                  ? `/${currentInstance}/p/l`
                  : `/${currentInstance}/p`;
              }}
            >
              <Icon icon="bus" />{' '}
              <small class="menu-double-lines">
                <Trans>
                  Go to my server (<b>{currentInstance}</b>)
                </Trans>
              </small>
            </MenuItem>
          )}
        </Menu2>
      }
    />
  );
}

export default Public;
