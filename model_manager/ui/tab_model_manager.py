"""
The Model Manager tab's markup.

Static HTML only, the same as the browser tab: the filter bar, the toolbar,
the progress panels and the empty containers the grid, details and image list
are rendered into by javascript/tabs/model_manager.mjs.
"""
import gradio as gr

from ..scheduler.load import wire_send_buttons
from .header import downloads_panel, header_actions


def create_ui():
    """Create the Model Manager tab UI."""
    with gr.Blocks(analytics_enabled=False) as model_manager_tab:
        # The entire UI is rendered by JavaScript using API calls
        # This provides the container and triggers JS initialization
        gr.HTML("""
            <div id="model_manager_app">
                <!-- Header -->
                <div class="model-manager-header">
                    <h2>Model Manager</h2>
                    <!-- The settings window: one, shared with the Civitai Browser -->
                    <!-- actions -->
                </div>

                <!-- Shown only when Civitai cannot be asked properly -->
                <div id="mm_api_key_warning" class="mm-banner" style="display: none;">
                    <span class="mm-banner-icon">!</span>
                    <span>
                        <strong>No Civitai API key.</strong>
                        Requests are limited to 0.5 per second instead of 6, and some
                        models refuse to download.
                        <button type="button" class="mm-banner-link" data-action="settings.open" data-focus="model_manager_civitai_api_key">Set one in the settings</button>, under Civitai account.
                    </span>
                </div>

                <!-- Notes to the user per release: filled by shared/notes.mjs -->
                <div id="mm_notes" class="mm-notes"></div>

                <!-- Filter bar: one toolbar (#497) - Search, the filters, Sort, then the
                     buttons, each group wrapping as one in a narrow tab; the rest behind
                     Advanced, collapsed, so the grid starts higher up the page. Every
                     filter is a menu button over the control a search reads, by id. -->
                <div class="model-manager-filters">
                    <div class="filter-toolbar">
                        <div class="filter-search">
                            <input type="text" id="mm_search" placeholder="Search name or trigger words, or model: / version: / hash: / file:" title="Prefixed searches match exactly: model:&lt;id&gt;, version:&lt;id&gt; and hash:&lt;hash&gt; each take one value or a comma-separated list, such as version:101,102, and file:&lt;filename&gt; takes one.">
                        </div>
                        <span class="filter-tool-group">
                            <div class="mm-multiselect filter-pick" id="mm_type_dropdown">
                                <button type="button" class="gen-group-button filter-menu-button mm-multiselect-display"
                                        data-action="modelManager.toggleTypeDropdown" data-hint="What the file is, read from the file itself"
                                        title="Type Checkpoint&#10;What the file is, read from the file itself"
                                        aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Type</span> <span id="mm_type_display" class="filter-menu-choice">Checkpoint</span></span></button>
                                <!-- One row is picked unless Select several is ticked (#341);
                                     the rows are file_identity.FILE_TYPES, in its order, and the
                                     LoRA row its LORA_FAMILY, shown in their place when the
                                     setting combines them. -->
                                <div class="mm-multiselect-panel" id="mm_type_panel">
                                    <label class="mm-multiselect-item"><input type="checkbox" value=""> All</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Checkpoint" checked> Checkpoint</label>
                                    <label class="mm-multiselect-item" data-lora-row hidden><input type="checkbox" value="LORA,LoCon,LoHa,LoKr,DoRA,LyCORIS Full"> LoRA, every kind</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="LORA"> LORA</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="LoCon"> LoCon</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="LoHa"> LoHa</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="LoKr"> LoKr</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="DoRA"> DoRA</label>
                                    <label class="mm-multiselect-item" data-lora-kind><input type="checkbox" value="LyCORIS Full"> LyCORIS Full</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="TextualInversion"> Embedding</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Hypernetwork"> Hypernetwork</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Controlnet"> ControlNet</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="VAE"> VAE</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Text Encoder"> Text Encoder</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Upscaler"> Upscaler</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Unknown"> Unknown</label>
                                    <div class="mm-multiselect-divider"></div>
                                    <label class="mm-multiselect-item"><input type="checkbox" id="mm_type_several"> Select several</label>
                                </div>
                            </div>
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_base_model_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Base model</span> <span class="filter-menu-choice">All</span></span></button>
                                    <div id="mm_base_model_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_base_model" hidden>
                                    <option value="">All</option>
                                </select>
                            </div>
                            <div class="mm-multiselect filter-pick" id="mm_nsfw_dropdown">
                                <button type="button" class="gen-group-button filter-menu-button mm-multiselect-display"
                                        data-action="modelManager.toggleNsfwDropdown" data-hint="How explicit each model is: the highest of Civitai&#39;s ratings for the model and the version, and of its most explicit stored image"
                                        title="NSFW Max: Unknown&#10;How explicit each model is: the highest of Civitai&#39;s ratings for the model and the version, and of its most explicit stored image"
                                        aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">NSFW</span> <span id="mm_nsfw_display" class="filter-menu-choice">Max: Unknown</span></span></button>
                                <div class="mm-multiselect-panel" id="mm_nsfw_panel">
                                    <label class="mm-multiselect-item"><input type="checkbox" value="PG" checked> PG</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="PG-13" checked> PG-13</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="R" checked> R</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="X" checked> X</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="XXX" checked> XXX</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Blocked" checked> Blocked</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Unknown" checked> Unknown</label>
                                    <div class="mm-multiselect-divider"></div>
                                    <label class="mm-multiselect-item"><input type="checkbox" id="mm_nsfw_use_max" checked> Use max level</label>
                                </div>
                            </div>
                            <!-- Today's checkboxes, in one list (#497): the button counts those
                                 that narrow the results - Only Show Models with SFW images. -->
                            <div class="mm-multiselect filter-pick" id="mm_options_dropdown">
                                <button type="button" id="mm_options_btn" class="gen-group-button filter-menu-button mm-multiselect-display"
                                        data-action="modelManager.toggleOptions" title="Options (none)&#10;Nothing ticked"
                                        aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Options</span> <span id="mm_options_display" class="filter-menu-choice">(none)</span></span></button>
                                <div class="mm-multiselect-panel" id="mm_options_panel">
                                    <label class="mm-multiselect-item">
                                        <input type="checkbox" id="mm_preview_show_nsfw"> Show NSFW Images In Model Preview
                                    </label>
                                    <label class="mm-multiselect-item" title="Leaves out models whose first 20 example images - of the version the card shows, in gallery order - include anything rated above PG-13, or not rated at all. The same check the Civitai Browser makes, on the images already synced. A model with none is left out too: nothing shows it is safe.">
                                        <input type="checkbox" id="mm_sfw_only"> Only Show Models with SFW images
                                    </label>
                                </div>
                            </div>
                        </span>
                        <span class="filter-tool-group">
                            <!-- Sort and its order: one menu, a section each (#497) -->
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_sort_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Sort</span> <span class="filter-menu-choice">Downloaded At, Descending</span></span></button>
                                    <div id="mm_sort_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_sort_by" hidden>
                                    <option value="name">Name</option>
                                    <option value="file_size">File Size</option>
                                    <option value="file_modified">File Modified</option>
                                    <option value="published_at">Published At</option>
                                    <option value="scanned_at">Scanned At</option>
                                    <option value="downloaded_at" selected>Downloaded At</option>
                                    <option value="updated_at">Updated At</option>
                                    <option value="rating">Rating</option>
                                    <option value="download_count">Download Count</option>
                                    <option value="image_count">Image Count</option>
                                </select>
                                <select id="mm_sort_order" hidden>
                                    <option value="asc">Ascending</option>
                                    <option value="desc" selected>Descending</option>
                                </select>
                            </div>
                        </span>
                        <!-- The buttons, at the row's end. A running sync's Cancel is on its
                             progress line; Log shows here while the log is hidden and holds
                             lines (shared/jobs.mjs). Previous Position goes before Load Models. -->
                        <span class="filter-tool-group filter-tool-buttons">
                            <button id="mm_sync_btn" class="mm-btn secondary mm-sync-btn" title="Read your model folders, then choose which models to refresh with Civitai, and how much of each">Sync</button>
                            <button id="mm_sync_log_btn" class="mm-btn secondary" style="display:none;" title="Show what the sync is doing, line by line">Log</button>
                            <button type="button" id="mm_reset_btn" class="mm-btn secondary filter-icon-btn" disabled
                                    data-action="modelManager.resetFilters" aria-label="Reset filters"
                                    title="Reset filters: everything is at its default.">
                                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                                     stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h15l-5.8 6.8v6.2L8.8 19.5v-8.2z"/><path d="M15.5 15l5 5M20.5 15l-5 5"/></svg>
                            </button>
                            <button type="button" id="mm_save_search_btn" class="mm-btn secondary filter-icon-btn"
                                    title="Save Search: save these filters as the search this tab opens with. Right-click to clear it."
                                    aria-label="Save Search: save these filters as the search this tab opens with. Right-click to clear it.">
                                <svg class="filter-save-disk" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                                     stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 3.5h11l3.5 3.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z"/>
                                    <path d="M7.5 3.5v5h8v-5"/><rect x="7" y="13" width="10" height="7.5" rx="1"/></svg>
                                <svg class="filter-save-tick" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                                     stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                                <svg class="filter-save-cross" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                                     stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>
                            </button>
                            <span id="mm_save_search_btn_said" class="filter-said" role="status"></span>
                            <button id="mm_load_btn" class="mm-btn primary">Load Models</button>
                        </span>
                    </div>
                    <details class="mm-advanced" id="mm_advanced">
                        <summary class="mm-advanced-summary">Advanced filters</summary>
                        <!-- One row of menu buttons and boxes that start with their names, wrapping (#497) -->
                        <div class="filter-advanced">
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_civitai_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Has Civitai Data</span> <span class="filter-menu-choice">All</span></span></button>
                                    <div id="mm_civitai_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_civitai" hidden>
                                    <option value="">All</option>
                                    <option value="Yes">Yes</option>
                                    <option value="No">No</option>
                                </select>
                            </div>
                            <div class="filter-pick" id="mm_checkpoint_type_group">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_checkpoint_type_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Checkpoint Type</span> <span class="filter-menu-choice">Any</span></span></button>
                                    <div id="mm_checkpoint_type_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_checkpoint_type" title="Only applies when Type includes Checkpoint" hidden>
                                    <option value="">Any</option>
                                    <option value="Trained">Trained</option>
                                    <option value="Merge">Merge</option>
                                    <option value="unknown">Unknown</option>
                                </select>
                            </div>
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_is_bookmarked_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Bookmarked</span> <span class="filter-menu-choice">All</span></span></button>
                                    <div id="mm_is_bookmarked_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_is_bookmarked" hidden>
                                    <option value="">All</option>
                                    <option value="true">Yes</option>
                                </select>
                            </div>
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_newer_version_btn" class="gen-group-button filter-menu-button"
                                            data-hint="Models Civitai lists a version of that is newer than any you have, as of each model&#39;s last sync. With a Base Model picked, only versions for that base model count, against the versions you have for it."
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Newer Version</span> <span class="filter-menu-choice">Any</span></span></button>
                                    <div id="mm_newer_version_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_newer_version" hidden>
                                    <option value="">Any</option>
                                    <option value="available">Available</option>
                                </select>
                            </div>
                            <!-- A box that starts with its name (#497) -->
                            <label class="filter-captioned"><span class="filter-caption">Min versions</span><input type="number" id="mm_min_versions" min="1" placeholder="Any"></label>
                            <div class="filter-captioned" title="The model file's size. A model shows if any of its local files is in range, with the newest that is. Either end can be left empty.">
                                <span class="filter-caption">File size (GB)</span>
                                <input type="number" id="mm_min_size" min="0" step="0.1" placeholder="Min">
                                <span>-</span>
                                <input type="number" id="mm_max_size" min="0" step="0.1" placeholder="Max">
                            </div>
                            <div class="mm-multiselect filter-pick" id="mm_commercial_dropdown">
                                <button type="button" class="gen-group-button filter-menu-button mm-multiselect-display"
                                        data-action="modelManager.toggleCommercialDropdown" title="Commercial Use All"
                                        aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Commercial Use</span> <span id="mm_commercial_display" class="filter-menu-choice">All</span></span></button>
                                <div class="mm-multiselect-panel" id="mm_commercial_panel">
                                    <label class="mm-multiselect-item"><input type="checkbox" value="None" checked> No commercial use permitted</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Image" checked> Sell generated images</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="RentCivit" checked> Use in paid generation services on Civitai</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Rent" checked> Use in paid generation services outside Civitai</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="Sell" checked> Sell the original model</label>
                                    <label class="mm-multiselect-item"><input type="checkbox" value="SellMerge" checked> Sell merged models</label>
                                </div>
                            </div>
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_allow_derivatives_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Share merges or derivative models</span> <span class="filter-menu-choice">Any</span></span></button>
                                    <div id="mm_allow_derivatives_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_allow_derivatives" title="Unknown covers models with no Civitai data, which have no licence to read" hidden>
                                    <option value="" selected>Any</option>
                                    <option value="true">Yes</option>
                                    <option value="false">No</option>
                                    <option value="unknown">Unknown</option>
                                </select>
                            </div>
                            <div class="filter-pick">
                                <span class="gen-group-anchor">
                                    <button type="button" id="mm_allow_different_license_btn" class="gen-group-button filter-menu-button"
                                            aria-haspopup="true" aria-expanded="false"><span class="gen-group-text"><span class="filter-menu-name">Apply a different license to derivative models</span> <span class="filter-menu-choice">Any</span></span></button>
                                    <div id="mm_allow_different_license_list" class="gen-order-list gen-menu-panel filter-pick-list" hidden></div>
                                </span>
                                <select id="mm_allow_different_license" title="Unknown covers models with no Civitai data, which have no licence to read" hidden>
                                    <option value="" selected>Any</option>
                                    <option value="true">Yes</option>
                                    <option value="false">No</option>
                                    <option value="unknown">Unknown</option>
                                </select>
                            </div>
                        </div>
                    </details>
                </div>

                <!-- Sync dialog: what to refresh, and what that will cost -->
                <dialog id="mm_sync_dialog" class="mm-window" aria-labelledby="mm_sync_dialog_title">
                    <div class="mm-dialog mm-sync-dialog">
                        <div class="mm-settings-head"><h3 id="mm_sync_dialog_title">Sync with Civitai</h3></div>
                        <div class="mm-settings-panes">
                            <div class="mm-settings-nav" role="radiogroup" aria-label="Which models">
                                <label class="mm-sync-scope">
                                    <input type="radio" name="mm_sync_scope" value="new" checked
                                           data-hint="Files Civitai has not been asked about yet, such as ones you copied into a model folder." data-start="Sync new files">
                                    <span><span>Never synced</span></span>
                                </label>
                                <label class="mm-sync-scope">
                                    <input type="radio" name="mm_sync_scope" value="all"
                                           data-hint="Every model Civitai knows. Their details are fetched again." data-start="Sync all models">
                                    <span><span>All models</span> <span class="mm-settings-count" id="mm_scope_all"></span></span>
                                </label>
                                <label class="mm-sync-scope">
                                    <input type="radio" name="mm_sync_scope" value="results"
                                           data-hint="Only the models your search shows right now, of those Civitai knows." data-start="Sync these results">
                                    <span><span>These search results</span> <span class="mm-settings-count" id="mm_scope_results"></span></span>
                                </label>
                                <label class="mm-sync-scope">
                                    <input type="radio" name="mm_sync_scope" value="stale"
                                           data-hint="Only models whose details are older than the time you pick." data-start="Sync older models">
                                    <span><span>Not synced in</span> <span class="mm-settings-count" id="mm_scope_stale"></span></span>
                                </label>
                                <label class="mm-sync-scope">
                                    <input type="radio" name="mm_sync_scope" value="force"
                                           data-hint="Reads each file in full and asks Civitai what it is. Slow, for files that are wrong or unknown." data-start="Force sync">
                                    <span><span>Force sync</span> <span class="mm-settings-count" id="mm_scope_force"></span></span>
                                </label>
                            </div>
                            <div class="mm-sync-pane">
                                <div>
                                    <h4 id="mm_sync_scope_name">Never synced</h4>
                                    <p class="mm-sync-hint" id="mm_sync_scope_hint"></p>
                                    <div class="mm-sync-picks" id="mm_sync_stale" role="radiogroup" aria-label="Not synced in" hidden>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="1"><span><span>1 day</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="2"><span><span>2 days</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="7" checked><span><span>7 days</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="30"><span><span>1 month</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="90"><span><span>3 months</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_stale_days" value="180"><span><span>6 months</span> <span class="mm-settings-count"></span></span></label>
                                    </div>
                                    <div class="mm-sync-picks" id="mm_sync_force" role="radiogroup" aria-label="Which files" hidden>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_force_mode" value="all"><span><span>All</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_force_mode" value="identified"><span><span>Identified</span> <span class="mm-settings-count"></span></span></label>
                                        <label class="mm-sync-pick"><input type="radio" name="mm_sync_force_mode" value="unidentified" checked><span><span>Unidentified</span> <span class="mm-settings-count"></span></span></label>
                                    </div>
                                    <div class="mm-dialog-section">
                                        <div class="mm-dialog-heading">Include</div>
                                        <label class="mm-dialog-option" title="Descriptions, tags, stats, licences, and whether each checkpoint is trained or merged. Always included.">
                                            <input type="checkbox" id="mm_sync_metadata" checked disabled>
                                            <span>Metadata</span>
                                            <span class="mm-dialog-cost" id="mm_cost_metadata"></span>
                                        </label>
                                        <label class="mm-dialog-option" title="Refetch each model's images">
                                            <input type="checkbox" id="mm_sync_images">
                                            <span>Images</span>
                                        </label>
                                        <div class="mm-dialog-sub" id="mm_sync_images_count">
                                            <label class="mm-dialog-option" title="Each model gets back as many images as it has now: none of its stored images is deleted.">
                                                <input type="radio" name="mm_sync_images_count" value="kept" checked>
                                                <span>As many as each model has now</span>
                                                <span class="mm-dialog-cost" id="mm_cost_images_kept"></span>
                                            </label>
                                            <label class="mm-dialog-option" title="Each model gets back its first page of images: the ones stored past it are deleted, and Load More fetches them again.">
                                                <input type="radio" name="mm_sync_images_count" value="first">
                                                <span id="mm_sync_images_first_label">First page of images per model</span>
                                                <span class="mm-dialog-cost" id="mm_cost_images_first"></span>
                                            </label>
                                        </div>
                                    </div>

                                    <div class="mm-dialog-notice" id="mm_sync_images_notice" hidden></div>
                                </div>
                            </div>
                        </div>
                        <!-- Over the buttons, whichever choice is picked. -->
                        <div class="mm-sync-every">
                            <details class="mm-sync-more" id="mm_sync_more">
                                <summary>More options <span id="mm_sync_more_state">none on</span></summary>
                                <label class="mm-dialog-option" title="Every sync first reads your model folders: it adds new files, forgets deleted ones, and reads what each new or changed file is - Checkpoint, LoRA, VAE, text encoder... - from its header. This reads every file's header again: after an update that recognises more kinds of file, or if a file shows as the wrong type. Headers only, so it adds little time.">
                                    <input type="checkbox" id="mm_sync_reread">
                                    <span>Read every file's header again</span>
                                </label>
                                <label class="mm-dialog-option">
                                    <input type="checkbox" id="mm_sync_move" disabled>
                                    <span id="mm_sync_move_label">Move files into their type's folder</span>
                                </label>
                                <div class="mm-dialog-note" id="mm_sync_move_note" hidden></div>
                                <details class="mm-misplaced" id="mm_sync_misplaced" hidden>
                                    <summary>Show which</summary>
                                    <ul id="mm_sync_misplaced_list"></ul>
                                </details>
                                <label class="mm-dialog-option" title="A sync keeps the files of a drive, a network share or a folder it cannot see - unplugged, asleep, not mapped yet - until it is back, and counts them in its summary. Ticked, this sync forgets every such file, on every drive, share or folder that is not there at this moment, as files deleted, with their details and galleries. Tick it when one is gone for good, with the others connected.">
                                    <input type="checkbox" id="mm_sync_forget">
                                    <span>Also forget files whose drive or folder is not there</span>
                                </label>
                            </details>
                            <div class="mm-dialog-notice" id="mm_sync_images_note">The images synced won't necessarily be the ones you have now: Civitai's order changes as new images arrive.</div>
                        </div>
                        <div class="mm-settings-foot">
                            <span class="mm-settings-status" id="mm_sync_estimate">Estimating...</span>
                            <div class="mm-dialog-actions">
                                <button id="mm_sync_dialog_cancel" class="mm-btn secondary">Cancel</button>
                                <button id="mm_sync_dialog_start" class="mm-btn primary">Sync new files</button>
                            </div>
                        </div>
                    </div>
                </dialog>

                <!-- Sync Progress -->
                <!-- Its display is the script's (jobs.mjs): the line inside lays out
                     the bar and its text beside Cancel, at the right end (#497). -->
                <div id="mm_sync_progress" class="model-manager-sync-progress" style="display: none;">
                    <div class="sync-progress-line">
                        <div class="sync-progress-main">
                            <div class="sync-progress-bar">
                                <div class="sync-progress-fill" id="mm_sync_fill"></div>
                            </div>
                            <div class="sync-progress-text" id="mm_sync_text">Preparing...</div>
                        </div>
                        <button id="mm_sync_cancel_btn" class="mm-btn danger" style="display:none;">Cancel</button>
                    </div>
                </div>

                <!-- The sync's log: every line the extension writes to the console
                     while it runs, in place of the grid until hidden. -->
                <div id="mm_sync_log" class="mm-sync-log" hidden>
                    <div class="mm-sync-log-head">
                        <span>Sync log</span>
                        <button type="button" id="mm_sync_log_hide" class="mm-btn mm-btn-small secondary">Hide</button>
                    </div>
                    <div id="mm_sync_log_lines" class="mm-sync-log-lines" role="log" aria-live="polite"></div>
                </div>

                <!-- While the SFW filter is on and a trained model decides what is
                     SFW: say so, and where to switch. Filled by model_manager.mjs. -->
                <div id="mm_sfw_only_banner" class="mm-banner" style="display: none;">
                    <span class="mm-banner-icon">i</span>
                    <span><strong>Only Show Models with SFW images is on.</strong>
                        <span id="mm_sfw_only_banner_model" class="mm-banner-note"></span></span>
                </div>

                <!-- Status -->
                <div id="mm_status" class="model-manager-status">
                    Ready. Click 'Load Models' to browse.
                </div>

                <!-- The grid's tabs: pinned models, and the rest. Filled by model_manager.mjs. -->
                <div id="mm_grid_tabs" class="mm-gallery-tabs mm-grid-tabs" role="tablist">
                    <button type="button" class="mm-gallery-tab" data-grid-tab="pinned" role="tab"
                            title="The models you pinned, with the 📌 on a card">📌 Pinned <span data-grid-count></span></button>
                    <button type="button" class="mm-gallery-tab active" data-grid-tab="others" role="tab"
                            title="Every model you have not pinned">Unpinned <span data-grid-count></span></button>
                </div>

                <!-- Model Grid -->
                <div id="mm_grid" class="model-grid">
                    <div class="model-grid-empty">Click 'Load Models' to browse your models.</div>
                </div>

                <!-- Downloads, shared with the Civitai Browser: either tab's show in both -->
                <!-- downloads -->

                <!-- Model Details (shown when model selected) -->
                <div id="mm_details" class="model-details" style="display: none;">
                    <!-- Details populated by JS -->
                </div>

                <!-- Model Images (shown when model selected) -->
                <div id="mm_images" class="model-images" style="display: none;">
                    <!-- Images populated by JS -->
                </div>
            </div>
        """.replace("<!-- actions -->", header_actions("model_manager"))
          .replace("<!-- downloads -->", downloads_panel("mm")), elem_id="model_manager_container")
        # Send's hidden buttons, if this is the first of our tabs built (#7).
        wire_send_buttons()

    return [(model_manager_tab, "Model Manager", "model_manager_tab")]
