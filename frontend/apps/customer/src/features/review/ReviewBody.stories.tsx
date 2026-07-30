import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { Button } from "@sethu/ui-web";

import { ActionBar } from "../../layouts/ActionBar";
import { AppBar } from "../../layouts/AppBar";
import { MobileShell } from "../../layouts/MobileShell";
import { ReviewBody } from "./ReviewBody";

const meta = {
  title: "Review/ReviewBody",
  component: ReviewBody,
  parameters: { layout: "centered" },
  args: {
    rating: 0,
    onRatingChange: () => {},
    comment: "",
    onCommentChange: () => {},
    error: null,
    onRetry: () => {},
  },
} satisfies Meta<typeof ReviewBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ canSubmit, children }: { canSubmit: boolean; children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={<AppBar title="Recent reviews" showBack />}
      actionBar={
        <ActionBar>
          <Button className="h-12 w-full" disabled={!canSubmit}>
            Done
          </Button>
        </ActionBar>
      }
    >
      {children}
    </MobileShell>
  );
}

/** Nothing rated yet: submit is disabled, because a rating of zero is not a rating. */
export const Empty: Story = {
  render: (args) => (
    <Framed canSubmit={false}>
      <ReviewBody {...args} />
    </Framed>
  ),
};

/** Tap the stars. They are a radiogroup at 44px each — a mis-tap becomes a technician's score. */
export const Interactive: Story = {
  render: (args) => {
    const [rating, setRating] = useState(0);
    const [comment, setComment] = useState("");
    return (
      <Framed canSubmit={rating > 0}>
        <ReviewBody
          {...args}
          rating={rating}
          onRatingChange={setRating}
          comment={comment}
          onCommentChange={setComment}
        />
      </Framed>
    );
  },
};

/** Rated, no comment. Perfectly valid — the comment is deliberately optional. */
export const RatedWithoutComment: Story = {
  render: (args) => (
    <Framed canSubmit>
      <ReviewBody {...args} rating={4} />
    </Framed>
  ),
};

export const RatedWithComment: Story = {
  render: (args) => (
    <Framed canSubmit>
      <ReviewBody {...args} rating={5} comment="Arrived on time and left the place spotless." />
    </Framed>
  ),
};

/** Submission failed. Copy comes from the error code, never the server's English statusText. */
export const Failed: Story = {
  render: (args) => (
    <Framed canSubmit>
      <ReviewBody
        {...args}
        rating={4}
        error={apiError(API_ERROR_CODES.network, "Failed to fetch")}
      />
    </Framed>
  ),
};
