import { Component, ECSComponent } from "@esengine/ecs-framework";

@ECSComponent("Carry")
export class Carry extends Component {
  resourceId: string | null = null;
  count = 0;
  capacity = 1;

  isEmpty(): boolean {
    return this.resourceId === null || this.count <= 0;
  }

  canTake(resourceId: string, count: number): boolean {
    return this.isEmpty() && resourceId.length > 0 && count > 0 && count <= this.capacity;
  }

  take(resourceId: string, count: number): boolean {
    if (!this.canTake(resourceId, count)) return false;
    this.resourceId = resourceId;
    this.count = count;
    return true;
  }

  clear(): void {
    this.resourceId = null;
    this.count = 0;
  }
}
