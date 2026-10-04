export class TailFollow {
  following = true;
  interacting = false;
  offset = 0;
  content = 0;
  viewport = 0;
  private direction = 0;
  get target() { return Math.max(0, this.content - this.viewport); }
  begin() { this.interacting = true; this.direction = 0; }
  scroll(offset: number) {
    const movement = offset - this.offset;
    if (this.interacting && Math.abs(movement) > 0.5) {
      this.direction = Math.sign(movement);
      if (movement < 0) this.following = false;
      else if (this.target - offset <= 24) this.following = true;
    }
    this.offset = offset;
  }
  end() {
    this.interacting = false;
    if (this.direction >= 0 && this.target - this.offset <= 2) this.following = true;
  }
  resume() { this.following = true; this.interacting = false; }
}
