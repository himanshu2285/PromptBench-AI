import { Button, Empty, Panel } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <Panel>
      <Empty title="This page does not exist" body="The experiment or dataset may have been deleted." action={<Button href="/">Back to overview</Button>} />
    </Panel>
  );
}
