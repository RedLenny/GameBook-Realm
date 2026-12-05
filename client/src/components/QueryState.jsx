import ErrorMessage from './ErrorMessage.jsx';
import Loading from './Loading.jsx';

// Loading and error states of a TanStack Query in one place:
//   <QueryState query={storyQuery}>{(data) => <StoryDetail story={data.story} />}</QueryState>
export default function QueryState({ query, loadingLabel, errorTitle, children }) {
  if (query.isPending) return <Loading label={loadingLabel} />;
  if (query.isError) return <ErrorMessage error={query.error} title={errorTitle} onRetry={() => query.refetch()} />;
  return typeof children === 'function' ? children(query.data) : children;
}
