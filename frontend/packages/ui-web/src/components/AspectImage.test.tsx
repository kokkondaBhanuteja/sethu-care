import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AspectImage } from "./AspectImage";

describe("AspectImage", () => {
  it("renders the image when a src is given", () => {
    render(
      <AspectImage
        src="https://images.unsplash.com/photo-example"
        alt="A technician at work"
        aspectRatio={16 / 9}
      />,
    );
    const image = screen.getByRole("img", { name: "A technician at work" });
    expect(image.tagName).toBe("IMG");
  });

  it("falls back to the placeholder glyph, not a blank box, when src is absent", () => {
    render(<AspectImage alt="A service with no photo yet" aspectRatio={16 / 9} />);
    expect(screen.queryByRole("img", { name: "A service with no photo yet" })).not.toBeNull();
    // The fallback is a labelled div, not an <img> — no network request was ever attempted.
    expect(document.querySelector("img")).toBeNull();
  });

  it("swaps to the fallback once the image fails to load", () => {
    render(
      <AspectImage
        src="https://images.unsplash.com/broken"
        alt="A service photo"
        aspectRatio={1}
      />,
    );
    const image = document.querySelector("img");
    expect(image).not.toBeNull();
    if (image) fireEvent.error(image);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "A service photo" })).toBeInTheDocument();
  });

  it("reserves the aspect ratio before the image loads, so the layout does not jump", () => {
    const { container } = render(
      <AspectImage
        src="https://images.unsplash.com/photo-example"
        alt="A service photo"
        aspectRatio={4 / 3}
      />,
    );
    expect(container.firstElementChild).toHaveStyle({ aspectRatio: "1.3333333333333333" });
  });
});
